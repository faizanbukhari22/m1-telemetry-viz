/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SIM_PROFILES, generateProfileSnapshot } from "../simulator/profiles";
import type {
  TelemetrySnapshot,
  TopologyManifest,
  WsEnvelope,
} from "../types/telemetryV1";

const STORAGE_KEY = "silicon_viz_selected_nodes_v1";
const HISTORY_LIMIT = 60;
const ANOMALY_LIMIT = 30;

export type TelemetryMode = "live" | "simulated";
export type ConnectionStatus = "connecting" | "connected" | "disconnected" | "simulated";

export interface AnomalyEvent {
  id: string;
  timestamp: string;
  nodeId: string;
  message: string;
}

export interface AnomalyExtractionResult {
  events: AnomalyEvent[];
  nextCriticalNodes: Set<string>;
  nextThrottle: boolean;
}

export interface SelectionReconcileResult {
  selectedIds: Set<string>;
  allSelected: boolean;
}

export function formatAnomalyTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const formatted = d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return formatted.startsWith("24:") ? `00:${formatted.slice(3)}` : formatted;
}

export function computeReconnectDelayMs(attempt: number): number {
  return Math.min(10_000, 1000 * 2 ** Math.max(0, attempt));
}

export function extractAnomaliesFromSnapshot(
  snap: TelemetrySnapshot,
  prevCriticalNodes: ReadonlySet<string>,
  prevThrottle: boolean,
  nextSeq: () => number = () => 0,
): AnomalyExtractionResult {
  const formattedTime = formatAnomalyTimestamp(snap.timestamp);
  const events: AnomalyEvent[] = [];
  const nextCriticalNodes = new Set<string>();

  for (const [id, m] of Object.entries(snap.nodes)) {
    if (m.tier === "critical") {
      nextCriticalNodes.add(id);
      if (!prevCriticalNodes.has(id)) {
        let detail: string;
        if (m.utilization_pct != null) {
          detail = `${m.utilization_pct}%`;
        } else if (m.read_mb_s != null || m.write_mb_s != null) {
          const ioTotal = Math.round(((m.read_mb_s ?? 0) + (m.write_mb_s ?? 0)) * 10) / 10;
          detail = `${ioTotal} MB/s`;
        } else {
          detail = "critical tier";
        }
        events.push({
          id: `${snap.timestamp}-${id}-${nextSeq()}`,
          timestamp: formattedTime,
          nodeId: id,
          message: `${id} reached critical load (${detail})`,
        });
      }
    }
  }

  const nextThrottle = Boolean(snap.thermal_throttle);
  if (nextThrottle && !prevThrottle) {
    events.push({
      id: `${snap.timestamp}-thermal-${nextSeq()}`,
      timestamp: formattedTime,
      nodeId: "thermal",
      message: "Thermal throttling detected — sustained clock reduction active",
    });
  }

  return { events, nextCriticalNodes, nextThrottle };
}

export function reconcileSelectedNodeIds(
  prevSelected: ReadonlySet<string>,
  prevManifest: TopologyManifest,
  nextManifest: TopologyManifest,
  wasAllSelectedFlag: boolean,
): SelectionReconcileResult {
  const validIds = new Set(nextManifest.nodes.map((n) => n.id));
  const hadAllPrev =
    wasAllSelectedFlag ||
    (prevManifest.nodes.length > 0 &&
      prevManifest.nodes.every((n) => prevSelected.has(n.id)));

  if (hadAllPrev) {
    return { selectedIds: validIds, allSelected: true };
  }

  const intersection = new Set([...prevSelected].filter((id) => validIds.has(id)));
  if (intersection.size > 0) {
    const allSelected =
      nextManifest.nodes.length > 0 &&
      nextManifest.nodes.every((n) => intersection.has(n.id));
    return { selectedIds: intersection, allSelected };
  }

  return { selectedIds: validIds, allSelected: true };
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name: unknown }).name === "AbortError"
  );
}

function readInitialSelectedFromUrlOrStorage(): string[] | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const urlNodes = params.get("nodes");
  if (urlNodes) {
    const parsed = urlNodes.split(",").map((s) => s.trim()).filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((x) => typeof x === "string")) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function useUniversalTelemetry() {
  const isStaticDemo = import.meta.env.VITE_STATIC_DEMO === "true";
  const [mode, setMode] = useState<TelemetryMode>(isStaticDemo ? "simulated" : "live");
  const [simProfileId, setSimProfileId] = useState<string>(SIM_PROFILES[0].id);
  const [manifest, setManifest] = useState<TopologyManifest>(SIM_PROFILES[0].manifest);
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(() =>
    generateProfileSnapshot(SIM_PROFILES[0].id, 0),
  );
  const [historyByNode, setHistoryByNode] = useState<Record<string, number[]>>({});
  const [anomalies, setAnomalies] = useState<AnomalyEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [isPageHidden, setIsPageHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false,
  );
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    isStaticDemo ? "simulated" : "connecting",
  );
  const [isOnlineDemoFallback, setIsOnlineDemoFallback] = useState(isStaticDemo);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveRetryNonce, setLiveRetryNonce] = useState(0);

  const [initialSelection] = useState(() => {
    const saved = readInitialSelectedFromUrlOrStorage();
    const defaultManifest = SIM_PROFILES[0].manifest;
    const ids = new Set(saved ?? defaultManifest.nodes.map((n) => n.id));
    const isAll =
      saved === null ||
      (defaultManifest.nodes.length > 0 &&
        defaultManifest.nodes.every((n) => ids.has(n.id)));
    return { ids, isAll };
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => initialSelection.ids);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const userRequestedLiveRef = useRef(false);
  const awaitingLiveSnapshotRef = useRef(false);
  const manifestRef = useRef<TopologyManifest>(manifest);
  manifestRef.current = manifest;
  const prevManifestRef = useRef<TopologyManifest>(SIM_PROFILES[0].manifest);
  const isAllSelectedRef = useRef<boolean>(initialSelection.isAll);
  const prevCriticalRef = useRef<Set<string>>(new Set());
  const prevThrottleRef = useRef<boolean>(false);
  const anomalySeqRef = useRef<number>(0);

  // Keep selectedIds valid whenever manifest changes, preserving "all selected" across profiles
  const reconcileSelection = useCallback((nextManifest: TopologyManifest) => {
    const prevManifest = prevManifestRef.current;
    prevManifestRef.current = nextManifest;
    setSelectedIds((prev) => {
      const res = reconcileSelectedNodeIds(
        prev,
        prevManifest,
        nextManifest,
        isAllSelectedRef.current,
      );
      isAllSelectedRef.current = res.allSelected;
      return res.selectedIds;
    });
  }, []);

  // Persist selection to localStorage and URL
  useEffect(() => {
    const list = [...selectedIds];
    const isAll =
      manifest.nodes.length > 0 &&
      manifest.nodes.every((n) => selectedIds.has(n.id));
    try {
      if (isAll) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      }
    } catch {
      // ignore storage errors
    }
    const url = new URL(window.location.href);
    if (isAll) {
      url.searchParams.delete("nodes");
    } else {
      url.searchParams.set("nodes", list.join(","));
    }
    window.history.replaceState({}, "", url.toString());
  }, [selectedIds, manifest.nodes]);

  useEffect(() => {
    const onVis = () => setIsPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const recordSnapshot = useCallback(
    (snap: TelemetrySnapshot, options?: { force?: boolean; resetHistory?: boolean }) => {
      const force = options?.force ?? false;
      const resetHistory = options?.resetHistory ?? false;
      if (!force && pausedRef.current) return;

      setSnapshot(snap);
      setHistoryByNode((prev) => {
        const next: Record<string, number[]> = resetHistory ? {} : { ...prev };
        for (const [id, m] of Object.entries(snap.nodes)) {
          const val = m.utilization_pct ?? ((m.read_mb_s ?? 0) + (m.write_mb_s ?? 0));
          const arr = [...(next[id] ?? []), val];
          next[id] = arr.length > HISTORY_LIMIT ? arr.slice(-HISTORY_LIMIT) : arr;
        }
        return next;
      });

      if (resetHistory) {
        prevCriticalRef.current = new Set();
        prevThrottleRef.current = false;
      }

      const { events, nextCriticalNodes, nextThrottle } = extractAnomaliesFromSnapshot(
        snap,
        prevCriticalRef.current,
        prevThrottleRef.current,
        () => anomalySeqRef.current++,
      );
      prevCriticalRef.current = nextCriticalNodes;
      prevThrottleRef.current = nextThrottle;

      if (events.length > 0) {
        setAnomalies((prev) => [...events.reverse(), ...prev].slice(0, ANOMALY_LIMIT));
      }
    },
    [],
  );

  // Live mode: fetch /api/v1/topology + open /ws/v1/telemetry, auto-fallback to SIM if unreachable
  useEffect(() => {
    if (mode !== "live") return;
    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    const controller = new AbortController();

    const connectWs = () => {
      if (cancelled) return;
      setConnectionStatus("connecting");
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${proto}//${window.location.host}/ws/v1/telemetry`);
      ws = socket;

      socket.onopen = () => {
        if (cancelled) return;
        reconnectAttempt = 0;
        setConnectionStatus("connected");
      };

      socket.onclose = () => {
        if (cancelled) return;
        setConnectionStatus("disconnected");
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
        }
        const delayMs = computeReconnectDelayMs(reconnectAttempt);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connectWs();
        }, delayMs);
      };

      socket.onmessage = (ev: MessageEvent<unknown>) => {
        if (cancelled || typeof ev.data !== "string") return;
        try {
          const env = JSON.parse(ev.data) as WsEnvelope;
          if (env.type === "topology") {
            setManifest(env.payload);
            reconcileSelection(env.payload);
            setHistoryByNode({});
            prevCriticalRef.current = new Set();
            prevThrottleRef.current = false;
            awaitingLiveSnapshotRef.current = true;
          } else if (env.type === "snapshot") {
            const force = awaitingLiveSnapshotRef.current;
            awaitingLiveSnapshotRef.current = false;
            recordSnapshot(env.payload, { force });
          }
        } catch {
          // Ignore malformed WebSocket messages
        }
      };
    };

    setConnectionStatus("connecting");
    setLiveError(null);
    setHistoryByNode({});
    prevCriticalRef.current = new Set();
    prevThrottleRef.current = false;
    awaitingLiveSnapshotRef.current = true;

    fetch("/api/v1/topology", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<TopologyManifest>;
      })
      .then((topo) => {
        if (cancelled) return;
        setManifest(topo);
        reconcileSelection(topo);
        setHistoryByNode({});
        prevCriticalRef.current = new Set();
        prevThrottleRef.current = false;
        awaitingLiveSnapshotRef.current = true;
        setLiveError(null);
        setIsOnlineDemoFallback(false);
        connectWs();
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        if (userRequestedLiveRef.current) {
          setIsOnlineDemoFallback(false);
          setConnectionStatus("disconnected");
          setLiveError(
            err instanceof Error ? err.message : "Backend unreachable at /api/v1/topology",
          );
          return;
        }
        setIsOnlineDemoFallback(true);
        setMode("simulated");
        setConnectionStatus("simulated");
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.onopen = null;
        ws.onclose = null;
        ws.onmessage = null;
        ws.close();
        ws = null;
      }
    };
  }, [mode, liveRetryNonce, reconcileSelection, recordSnapshot]);

  // Simulated mode tick loop
  useEffect(() => {
    if (mode !== "simulated") return;
    const profile = SIM_PROFILES.find((p) => p.id === simProfileId) ?? SIM_PROFILES[0];
    setManifest(profile.manifest);
    reconcileSelection(profile.manifest);
    setConnectionStatus("simulated");
    let tick = 0;
    recordSnapshot(generateProfileSnapshot(profile.id, tick), {
      force: true,
      resetHistory: true,
    });
    const timer = window.setInterval(() => {
      if (pausedRef.current || (typeof document !== "undefined" && document.hidden)) return;
      tick += 1;
      recordSnapshot(generateProfileSnapshot(profile.id, tick));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, simProfileId, reconcileSelection, recordSnapshot]);

  const toggleNode = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size <= 1) return prev; // Keep at least 1 component selected
        next.delete(id);
      } else {
        next.add(id);
      }
      isAllSelectedRef.current =
        manifestRef.current.nodes.length > 0 &&
        manifestRef.current.nodes.every((n) => next.has(n.id));
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    isAllSelectedRef.current = true;
    setSelectedIds(new Set(manifestRef.current.nodes.map((n) => n.id)));
  }, []);

  const soloNode = useCallback((id: string) => {
    isAllSelectedRef.current =
      manifestRef.current.nodes.length === 1 &&
      manifestRef.current.nodes[0].id === id;
    setSelectedIds(new Set([id]));
  }, []);

  const applyPreset = useCallback((ids: string[]) => {
    if (ids.length > 0) {
      const next = new Set(ids);
      isAllSelectedRef.current =
        manifestRef.current.nodes.length > 0 &&
        manifestRef.current.nodes.every((n) => next.has(n.id));
      setSelectedIds(next);
    }
  }, []);

  const togglePaused = useCallback(() => setPaused((p) => !p), []);
  const clearAnomalies = useCallback(() => setAnomalies([]), []);

  const handleSetMode = useCallback((nextMode: TelemetryMode) => {
    if (nextMode === "live") {
      userRequestedLiveRef.current = true;
      setLiveError(null);
      setIsOnlineDemoFallback(false);
      setMode("live");
      setLiveRetryNonce((n) => n + 1);
    } else {
      userRequestedLiveRef.current = false;
      setLiveError(null);
      setMode("simulated");
    }
  }, []);

  const retryLive = useCallback(() => {
    userRequestedLiveRef.current = true;
    setLiveError(null);
    setMode("live");
    setLiveRetryNonce((n) => n + 1);
  }, []);

  return useMemo(
    () => ({
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
      setMode: handleSetMode,
      simProfileId,
      setSimProfileId,
      selectedIds,
      toggleNode,
      selectAll,
      soloNode,
      applyPreset,
      paused,
      togglePaused,
      isPageHidden,
      connectionStatus,
      isOnlineDemoFallback,
      liveError,
      retryLive,
    }),
    [
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
      handleSetMode,
      simProfileId,
      selectedIds,
      toggleNode,
      selectAll,
      soloNode,
      applyPreset,
      paused,
      togglePaused,
      isPageHidden,
      connectionStatus,
      isOnlineDemoFallback,
      liveError,
      retryLive,
    ],
  );
}
