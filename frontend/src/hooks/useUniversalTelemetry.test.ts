import { describe, expect, it } from "vitest";
import { SIM_PROFILES } from "../simulator/profiles";
import type { TelemetrySnapshot } from "../types/telemetryV1";
import {
  computeReconnectDelayMs,
  extractAnomaliesFromSnapshot,
  formatAnomalyTimestamp,
  reconcileSelectedNodeIds,
} from "./useUniversalTelemetry";

function makeSnap(
  overrides: Partial<TelemetrySnapshot> = {},
): TelemetrySnapshot {
  return {
    schema_version: "1.0",
    timestamp: "2026-11-26T10:21:20.000Z",
    thermal_throttle: false,
    nodes: {},
    edges: {},
    top_processes: [],
    ...overrides,
  };
}

describe("useUniversalTelemetry helpers", () => {
  it("formats critical I/O node anomalies in MB/s instead of 0%", () => {
    const snap = makeSnap({
      nodes: {
        "storage.nvme0": {
          read_mb_s: 1450.4,
          write_mb_s: 820.2,
          tier: "critical",
        },
        "gpu.0": {
          utilization_pct: 93.5,
          tier: "critical",
        },
      },
    });
    const res = extractAnomaliesFromSnapshot(snap, new Set(), false);
    expect(res.events).toHaveLength(2);
    expect(res.events[0].message).toContain("2270.6 MB/s");
    expect(res.events[0].message).not.toContain("0%");
    expect(res.events[1].message).toContain("93.5%");
    expect(res.events[0].timestamp).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });

  it("edge-triggers critical nodes and thermal_throttle without repeating on sustained load", () => {
    let seq = 0;
    const snap1 = makeSnap({
      thermal_throttle: true,
      nodes: {
        "gpu.0": { utilization_pct: 95, tier: "critical" },
      },
    });
    const r1 = extractAnomaliesFromSnapshot(snap1, new Set(), false, () => seq++);
    expect(r1.events.map((e) => e.nodeId)).toEqual(["gpu.0", "thermal"]);

    // Sustained critical + throttle on next tick -> zero duplicate alerts
    const r2 = extractAnomaliesFromSnapshot(
      snap1,
      r1.nextCriticalNodes,
      r1.nextThrottle,
      () => seq++,
    );
    expect(r2.events).toHaveLength(0);

    // Recovery -> clears state so subsequent spike re-triggers
    const snapRecovered = makeSnap({
      thermal_throttle: false,
      nodes: { "gpu.0": { utilization_pct: 40, tier: "nominal" } },
    });
    const r3 = extractAnomaliesFromSnapshot(
      snapRecovered,
      r2.nextCriticalNodes,
      r2.nextThrottle,
      () => seq++,
    );
    expect(r3.events).toHaveLength(0);

    const r4 = extractAnomaliesFromSnapshot(
      snap1,
      r3.nextCriticalNodes,
      r3.nextThrottle,
      () => seq++,
    );
    expect(r4.events.map((e) => e.nodeId)).toEqual(["gpu.0", "thermal"]);
  });

  it("formats valid ISO timestamps to HH:MM:SS and passes through invalid strings", () => {
    expect(formatAnomalyTimestamp("2026-11-26T10:21:20.000Z")).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatAnomalyTimestamp("10:21:20")).toBe("10:21:20");
  });

  it("preserves all-selected across manifest profile switches while keeping explicit subsets", () => {
    const apple = SIM_PROFILES[0].manifest; // 7 nodes
    const dual4090 = SIM_PROFILES[2].manifest; // 8 nodes
    const cloud = SIM_PROFILES[3].manifest; // 5 nodes

    const appleAll = new Set(apple.nodes.map((n) => n.id));
    const res1 = reconcileSelectedNodeIds(appleAll, apple, dual4090, true);
    expect(res1.allSelected).toBe(true);
    expect(res1.selectedIds.size).toBe(dual4090.nodes.length);

    const res2 = reconcileSelectedNodeIds(res1.selectedIds, dual4090, cloud, res1.allSelected);
    expect(res2.allSelected).toBe(true);
    expect(res2.selectedIds.size).toBe(cloud.nodes.length);

    // Explicit subset keeps intersecting IDs when not all-selected
    const subset = new Set(["gpu.0", "storage.nvme0"]);
    const resSubset = reconcileSelectedNodeIds(subset, apple, dual4090, false);
    expect(resSubset.allSelected).toBe(false);
    expect([...resSubset.selectedIds]).toEqual(["gpu.0", "storage.nvme0"]);
  });

  it("computes exponential backoff reconnect delays capped at 10s", () => {
    expect(computeReconnectDelayMs(0)).toBe(1000);
    expect(computeReconnectDelayMs(1)).toBe(2000);
    expect(computeReconnectDelayMs(2)).toBe(4000);
    expect(computeReconnectDelayMs(3)).toBe(8000);
    expect(computeReconnectDelayMs(4)).toBe(10000);
    expect(computeReconnectDelayMs(10)).toBe(10000);
  });
});
