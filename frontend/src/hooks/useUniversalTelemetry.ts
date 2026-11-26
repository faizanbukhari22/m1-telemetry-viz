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

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const saved = readInitialSelectedFromUrlOrStorage();
    return new Set(saved ?? SIM_PROFILES[0].manifest.nodes.map((n) => n.id));
  });

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const awaitingLiveSnapshotRef = useRef(false);

  // Keep selectedIds valid whenever manifest changes
  const reconcileSelection = useCallback((nextManifest: TopologyManifest) => {
    const validIds = new Set(nextManifest.nodes.map((n) => n.id));
    setSelectedIds((prev) => {
      const intersection = new Set([...prev].filter((id) => validIds.has(id)));
      return intersection.size > 0 ? intersection : validIds;
    });
  }, []);

  // Persist selection to localStorage and URL
  useEffect(() => {
    const list = [...selectedIds];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore storage errors
    }
    const url = new URL(window.location.href);
    if (list.length === manifest.nodes.length) {
      url.searchParams.delete("nodes");
    } else {
      url.searchParams.set("nodes", list.join(","));
    }
    window.history.replaceState({}, "", url.toString());
  }, [selectedIds, manifest.nodes.length]);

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

      const newAnomalies: AnomalyEvent[] = [];
      for (const [id, m] of Object.entries(snap.nodes)) {
        if (m.tier === "critical") {
          newAnomalies.push({
            id: `${snap.timestamp}-${id}`,
            timestamp: snap.timestamp,
            nodeId: id,
            message: `${id} reached critical load (${m.utilization_pct ?? 0}%)`,
          });
        }
      }
      if (newAnomalies.length > 0) {
        setAnomalies((prev) => [...newAnomalies.reverse(), ...prev].slice(0, ANOMALY_LIMIT));
      }
    },
    [],
  );

  // Live mode: fetch /api/v1/topology + open /ws/v1/telemetry, auto-fallback to SIM if unreachable
  useEffect(() => {
    if (mode !== "live") return;
    let cancelled = false;
    let ws: WebSocket | null = null;
    const controller = new AbortController();

    setConnectionStatus("connecting");
    setHistoryByNode({});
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
        awaitingLiveSnapshotRef.current = true;
        setIsOnlineDemoFallback(false);

        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${window.location.host}/ws/v1/telemetry`);
        ws.onopen = () => {
          if (!cancelled) setConnectionStatus("connected");
        };
        ws.onclose = () => {
          if (!cancelled) setConnectionStatus("disconnected");
        };
        ws.onmessage = (ev: MessageEvent<unknown>) => {
          if (cancelled || typeof ev.data !== "string") return;
          try {
            const env = JSON.parse(ev.data) as WsEnvelope;
            if (env.type === "topology") {
              setManifest(env.payload);
              reconcileSelection(env.payload);
              setHistoryByNode({});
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
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        setIsOnlineDemoFallback(true);
        setMode("simulated");
        setConnectionStatus("simulated");
      });

    return () => {
      cancelled = true;
      controller.abort();
      ws?.close();
    };
  }, [mode, reconcileSelection, recordSnapshot]);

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
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(manifest.nodes.map((n) => n.id)));
  }, [manifest.nodes]);

  const soloNode = useCallback((id: string) => {
    setSelectedIds(new Set([id]));
  }, []);

  const applyPreset = useCallback((ids: string[]) => {
    if (ids.length > 0) setSelectedIds(new Set(ids));
  }, []);

  const togglePaused = useCallback(() => setPaused((p) => !p), []);
  const clearAnomalies = useCallback(() => setAnomalies([]), []);

  return useMemo(
    () => ({
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
      setMode,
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
    }),
    [
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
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
    ],
  );
}
