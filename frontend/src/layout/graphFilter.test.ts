import { describe, expect, it } from "vitest";
import type { TelemetrySnapshot, TopologyManifest } from "../types/telemetryV1";
import { computeVisibleGraph, resolveEdgeFlow } from "./graphFilter";

const MANIFEST: TopologyManifest = {
  schema_version: "1.0",
  host: { os: "Darwin", arch: "arm64", hostname: "m1", cpu_model: "M1", is_unified_memory: true },
  nodes: [
    { id: "cpu.p", kind: "cpu", label: "P-Cluster", vendor: "apple", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.0", kind: "gpu", label: "GPU", vendor: "apple", specs: {}, capabilities: ["utilization"] },
    { id: "mem.uma", kind: "memory", label: "Unified Memory", vendor: "apple", specs: {}, capabilities: ["memory"] },
    { id: "storage.ssd", kind: "storage", label: "NVMe SSD", vendor: "generic", specs: {}, capabilities: ["io"] },
  ],
  edges: [
    { id: "e1", source: "cpu.p", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
    { id: "e2", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
    { id: "e3", source: "mem.uma", target: "storage.ssd", bus_type: "nvme", label: "NVMe I/O" },
  ],
};

describe("computeVisibleGraph", () => {
  it("enters hero mode with 0 edges when 0 or 1 node is selected", () => {
    const empty = computeVisibleGraph(MANIFEST, new Set());
    expect(empty.layoutMode).toBe("hero");
    expect(empty.nodes).toHaveLength(0);
    expect(empty.edges).toHaveLength(0);

    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0"]));
    expect(g.layoutMode).toBe("hero");
    expect(g.nodes.map((n) => n.id)).toEqual(["gpu.0"]);
    expect(g.edges).toHaveLength(0);
  });

  it("creates a bridged indirect edge when intermediate node is unselected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0", "storage.ssd"]));
    expect(g.layoutMode).toBe("bridge");
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].kind).toBe("bridged");
    expect(g.edges[0].viaLabels).toEqual(["Unified Memory"]);
    expect(g.edges[0].underlyingEdgeIds).toEqual(["e2", "e3"]);
  });

  it("returns direct edges and board mode when all 4 nodes selected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["cpu.p", "gpu.0", "mem.uma", "storage.ssd"]));
    expect(g.layoutMode).toBe("board");
    expect(g.edges.every((e) => e.kind === "direct")).toBe(true);
    expect(g.edges).toHaveLength(3);
  });

  it("handles 3 selected nodes in bridge mode with direct and bridged edges", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["cpu.p", "gpu.0", "storage.ssd"]));
    expect(g.layoutMode).toBe("bridge");
    expect(g.edges.every((e) => e.kind === "bridged")).toBe(true);
    expect(g.edges).toHaveLength(3);
  });
});

describe("resolveEdgeFlow", () => {
  const bridgedEdge = computeVisibleGraph(MANIFEST, new Set(["gpu.0", "storage.ssd"])).edges[0];

  it("returns idle flow when snapshot is null or underlying edges are missing", () => {
    expect(resolveEdgeFlow(bridgedEdge, null)).toEqual({
      activity_pct: 0,
      direction: "bidirectional",
      tier: "idle",
    });

    const emptySnap: TelemetrySnapshot = {
      schema_version: "1.0",
      timestamp: "2026-11-26T00:00:00Z",
      thermal_throttle: false,
      nodes: {},
      edges: {},
      top_processes: [],
    };
    expect(resolveEdgeFlow(bridgedEdge, emptySnap)).toEqual({
      activity_pct: 0,
      direction: "bidirectional",
      tier: "idle",
    });
  });

  it("computes bottleneck activity and lowest tier across bridged hops", () => {
    const snap: TelemetrySnapshot = {
      schema_version: "1.0",
      timestamp: "2026-11-26T00:00:00Z",
      thermal_throttle: false,
      nodes: {},
      edges: {
        e2: { activity_pct: 82, throughput_mb_s: 12000, direction: "bidirectional", tier: "elevated" },
        e3: { activity_pct: 25, throughput_mb_s: 1500, direction: "src_to_dst", tier: "nominal" },
      },
      top_processes: [],
    };
    expect(resolveEdgeFlow(bridgedEdge, snap)).toEqual({
      activity_pct: 25,
      throughput_mb_s: 12000,
      direction: "bidirectional",
      tier: "nominal",
    });
  });
});
