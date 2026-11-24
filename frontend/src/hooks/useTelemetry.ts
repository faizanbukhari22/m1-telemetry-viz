import { useEffect, useRef, useState } from "react";
import { generatePresetFrame } from "../simulator/presets";
import type {
  ConnectionStatus,
  SimulatorPresetId,
  TelemetryFrame,
  TelemetryMode,
} from "../types/telemetry";

const STALE_THRESHOLD_MS = 3000;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  if (window.location.port === "5173") {
    return `${protocol}//${window.location.host}/ws/telemetry`;
  }
  return `${protocol}//${window.location.hostname || "localhost"}:${window.location.port || "8765"}/ws/telemetry`;
}

export interface UseTelemetryResult {
  frame: TelemetryFrame;
  mode: TelemetryMode;
  setMode: (mode: TelemetryMode) => void;
  preset: SimulatorPresetId;
  setPreset: (preset: SimulatorPresetId) => void;
  connectionStatus: ConnectionStatus;
  isStale: boolean;
  tickCount: number;
  lastUpdatedAt: number | null;
}

export function useTelemetry(
  initialMode: TelemetryMode = "live",
): UseTelemetryResult {
  const [mode, setMode] = useState<TelemetryMode>(initialMode);
  const [preset, setPreset] = useState<SimulatorPresetId>("idle");
  const [frame, setFrame] = useState<TelemetryFrame>(() =>
    generatePresetFrame("idle", 0),
  );
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("disconnected");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [tickCount, setTickCount] = useState<number>(0);

  const simTickRef = useRef(0);
  const lastLiveFrameAtRef = useRef<number | null>(null);

  // Deterministic 1 Hz simulator loop when in "simulated" mode
  useEffect(() => {
    if (mode !== "simulated") return;

    setConnectionStatus("disconnected");
    setIsStale(false);
    simTickRef.current = 0;

    const emit = () => {
      const next = generatePresetFrame(preset, simTickRef.current);
      simTickRef.current += 1;
      setFrame(next);
      setLastUpdatedAt(Date.now());
      setTickCount((c) => c + 1);
    };

    emit();
    const interval = window.setInterval(emit, 1000);
    return () => window.clearInterval(interval);
  }, [mode, preset]);

  // Live WebSocket connection with exponential backoff + stale-frame detector
  useEffect(() => {
    if (mode !== "live") return;

    let closedByUser = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    lastLiveFrameAtRef.current = null;
    setIsStale(false);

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
          const now = Date.now();
          lastLiveFrameAtRef.current = now;
          setFrame(parsed);
          setLastUpdatedAt(now);
          setIsStale(false);
          setTickCount((c) => c + 1);
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onerror = () => {
        // onclose will handle backoff scheduling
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
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws !== null) {
        ws.close();
      }
    };
  }, [mode]);

  return {
    frame,
    mode,
    setMode,
    preset,
    setPreset,
    connectionStatus,
    isStale,
    tickCount,
    lastUpdatedAt,
  };
}
