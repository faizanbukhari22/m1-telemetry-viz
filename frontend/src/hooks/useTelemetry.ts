import { useCallback, useEffect, useRef, useState } from "react";
import { generatePresetFrame } from "../simulator/presets";
import type {
  AnomalyEvent,
  ConnectionStatus,
  SimulatorPresetId,
  TelemetryFrame,
  TelemetryHistory,
  TelemetryMode,
} from "../types/telemetry";

const STALE_THRESHOLD_MS = 3000;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;
const HISTORY_MAX_LEN = 60;
const ANOMALY_MAX_LEN = 30;

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  if (window.location.port === "5173") {
    return `${protocol}//${window.location.host}/ws/telemetry`;
  }
  return `${protocol}//${window.location.hostname || "localhost"}:${window.location.port || "8765"}/ws/telemetry`;
}

function emptyHistory(): TelemetryHistory {
  return {
    soc_power: [],
    p_cluster: [],
    e_cluster: [],
    gpu: [],
    ane: [],
    memory: [],
    ssd: [],
    network: [],
  };
}

function pushRing(arr: number[], val: number): number[] {
  const next = arr.length >= HISTORY_MAX_LEN ? arr.slice(1) : arr.slice();
  next.push(val);
  return next;
}

function extractAnomalies(frame: TelemetryFrame): Array<Omit<AnomalyEvent, "id" | "timestamp">> {
  const found: Array<Omit<AnomalyEvent, "id" | "timestamp">> = [];
  if (frame.thermal_throttle) {
    found.push({
      level: "critical",
      subsystem: "Thermal",
      message: `Clock throttling detected (P-Cluster ${frame.p_cluster.freq_mhz} MHz, GPU ${frame.gpu.freq_mhz} MHz)`,
    });
  }
  if (frame.memory.swap_used_gb >= 2.0) {
    found.push({
      level: "critical",
      subsystem: "Memory",
      message: `Swap cliff active: ${frame.memory.swap_used_gb.toFixed(2)} GB swap (${frame.memory.pressure_pct.toFixed(0)}% pressure)`,
    });
  } else if (frame.memory.pressure_pct >= 80) {
    found.push({
      level: "elevated",
      subsystem: "Memory",
      message: `High UMA memory pressure: ${frame.memory.pressure_pct.toFixed(0)}% (${frame.memory.used_gb.toFixed(1)} GB used)`,
    });
  }
  if (frame.gpu.tier === "critical") {
    found.push({
      level: "critical",
      subsystem: "GPU",
      message: `8-Core GPU saturated at ${frame.gpu.utilization_pct.toFixed(0)}% (${frame.gpu.power_watts.toFixed(1)} W)`,
    });
  }
  const ssdTotal = frame.ssd.read_mb_s + frame.ssd.write_mb_s;
  if (frame.ssd.tier === "critical") {
    found.push({
      level: "critical",
      subsystem: "NVMe SSD",
      message: `Heavy NVMe paging/I/O: ${(ssdTotal / 1000).toFixed(2)} GB/s combined`,
    });
  }
  return found;
}

export interface UseTelemetryResult {
  frame: TelemetryFrame;
  history: TelemetryHistory;
  anomalies: AnomalyEvent[];
  clearAnomalies: () => void;
  mode: TelemetryMode;
  setMode: (mode: TelemetryMode) => void;
  preset: SimulatorPresetId;
  setPreset: (preset: SimulatorPresetId) => void;
  paused: boolean;
  togglePaused: () => void;
  isPageHidden: boolean;
  connectionStatus: ConnectionStatus;
  isStale: boolean;
  tickCount: number;
}

export function useTelemetry(
  initialMode: TelemetryMode = "live",
): UseTelemetryResult {
  const [mode, setMode] = useState<TelemetryMode>(initialMode);
  const [preset, setPreset] = useState<SimulatorPresetId>("mlx");
  const [paused, setPaused] = useState<boolean>(false);
  const [isPageHidden, setIsPageHidden] = useState<boolean>(
    typeof document !== "undefined" ? document.visibilityState === "hidden" : false,
  );
  const [frame, setFrame] = useState<TelemetryFrame>(() =>
    generatePresetFrame("mlx", 0),
  );
  const [history, setHistory] = useState<TelemetryHistory>(emptyHistory);
  const [anomalies, setAnomalies] = useState<AnomalyEvent[]>([]);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("disconnected");
  const [isStale, setIsStale] = useState<boolean>(false);
  const [tickCount, setTickCount] = useState<number>(0);

  const simTickRef = useRef(0);
  const lastLiveFrameAtRef = useRef<number | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const activeAlertKeysRef = useRef<Set<string>>(new Set());

  const togglePaused = useCallback(() => setPaused((p) => !p), []);
  const clearAnomalies = useCallback(() => {
    setAnomalies([]);
    activeAlertKeysRef.current.clear();
  }, []);

  const ingestFrame = useCallback((next: TelemetryFrame) => {
    if (pausedRef.current) return;
    setFrame(next);
    setTickCount((c) => c + 1);
    setHistory((prev) => ({
      soc_power: pushRing(prev.soc_power, next.soc_power_watts),
      p_cluster: pushRing(prev.p_cluster, next.p_cluster.utilization_pct),
      e_cluster: pushRing(prev.e_cluster, next.e_cluster.utilization_pct),
      gpu: pushRing(prev.gpu, next.gpu.utilization_pct),
      ane: pushRing(prev.ane, next.ane_power_watts),
      memory: pushRing(prev.memory, next.memory.pressure_pct),
      ssd: pushRing(prev.ssd, next.ssd.read_mb_s + next.ssd.write_mb_s),
      network: pushRing(prev.network, next.network.read_mb_s + next.network.write_mb_s),
    }));

    const detected = extractAnomalies(next);
    const currentKeys = new Set(detected.map((d) => `${d.subsystem}:${d.level}`));
    const newlyTriggered = detected.filter(
      (d) => !activeAlertKeysRef.current.has(`${d.subsystem}:${d.level}`),
    );
    activeAlertKeysRef.current = currentKeys;

    if (newlyTriggered.length > 0) {
      const timeStr = new Date().toLocaleTimeString([], {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      setAnomalies((prev) => {
        const added: AnomalyEvent[] = newlyTriggered.map((item, idx) => ({
          id: `${Date.now()}-${idx}-${item.subsystem}`,
          timestamp: timeStr,
          ...item,
        }));
        return [...added, ...prev].slice(0, ANOMALY_MAX_LEN);
      });
    }
  }, []);

  // Track browser tab visibility so animations pause on hidden tabs (<0.5W GPU budget)
  useEffect(() => {
    const onVis = () => setIsPageHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Deterministic 1 Hz simulator loop
  useEffect(() => {
    if (mode !== "simulated") return;

    setConnectionStatus("disconnected");
    setIsStale(false);
    simTickRef.current = 0;
    setHistory(emptyHistory());
    activeAlertKeysRef.current.clear();

    const emit = () => {
      const next = generatePresetFrame(preset, simTickRef.current);
      simTickRef.current += 1;
      ingestFrame(next);
    };

    emit();
    const interval = window.setInterval(emit, 1000);
    return () => window.clearInterval(interval);
  }, [mode, preset, ingestFrame]);

  // Live WebSocket connection with exponential backoff + stale-frame detector
  useEffect(() => {
    if (mode !== "live") return;

    let closedByUser = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    lastLiveFrameAtRef.current = null;
    setIsStale(false);
    setHistory(emptyHistory());
    activeAlertKeysRef.current.clear();

    const connect = () => {
      if (closedByUser) return;
      setConnectionStatus(attempt === 0 ? "connecting" : "reconnecting");

      try {
        ws = new WebSocket(getWebSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (closedByUser) return;
        attempt = 0;
        setConnectionStatus("connected");
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        if (closedByUser) return;
        try {
          const parsed = JSON.parse(event.data) as TelemetryFrame;
          lastLiveFrameAtRef.current = Date.now();
          setIsStale(false);
          ingestFrame(parsed);
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setConnectionStatus("reconnecting");
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (closedByUser) return;
      const delay = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    connect();

    const staleWatchdog = window.setInterval(() => {
      const last = lastLiveFrameAtRef.current;
      if (last === null || Date.now() - last > STALE_THRESHOLD_MS) {
        setIsStale(true);
      }
    }, 1000);

    return () => {
      closedByUser = true;
      window.clearInterval(staleWatchdog);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws !== null) ws.close();
    };
  }, [mode, ingestFrame]);

  return {
    frame,
    history,
    anomalies,
    clearAnomalies,
    mode,
    setMode,
    preset,
    setPreset,
    paused,
    togglePaused,
    isPageHidden,
    connectionStatus,
    isStale,
    tickCount,
  };
}
