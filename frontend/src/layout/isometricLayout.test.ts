import { describe, expect, it } from "vitest";
import type { TopologyManifest } from "../types/telemetryV1";
import { computeVisibleGraph } from "./graphFilter";
import { computeIsometricLayout } from "./isometricLayout";

const MANIFEST: TopologyManifest = {
  schema_version: "1.0",
  host: { os: "Linux", arch: "x86_64", hostname: "ai", cpu_model: "Ryzen", is_unified_memory: false },
  nodes: [
    { id: "cpu.0", kind: "cpu", label: "CPU", vendor: "amd", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.0", kind: "gpu", label: "RTX 0", vendor: "nvidia", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.1", kind: "gpu", label: "RTX 1", vendor: "nvidia", specs: {}, capabilities: ["utilization"] },
    { id: "mem.ram", kind: "memory", label: "RAM", vendor: "generic", specs: {}, capabilities: ["memory"] },
    { id: "mem.vram.0", kind: "memory", label: "VRAM 0", vendor: "nvidia", specs: {}, capabilities: ["memory"] },
    { id: "storage.nvme0", kind: "storage", label: "NVMe", vendor: "generic", specs: {}, capabilities: ["io"] },
  ],
  edges: [],
};

describe("computeIsometricLayout", () => {
  it("returns empty nodes when 0 nodes are selected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set());
    const layout = computeIsometricLayout(g, 1000, 620);
    expect(layout.layoutMode).toBe("hero");
    expect(layout.nodes).toHaveLength(0);
  });

  it("centers single node in hero mode", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0"]));
    const layout = computeIsometricLayout(g, 1000, 620);
    expect(layout.nodes[0].x).toBe(500);
    expect(layout.nodes[0].y).toBe(290);
    expect(layout.nodes[0].scale).toBeGreaterThan(1);
  });

  it("spreads 2 and 3 nodes horizontally in bridge mode", () => {
    const g2 = computeVisibleGraph(MANIFEST, new Set(["gpu.0", "storage.nvme0"]));
    const l2 = computeIsometricLayout(g2, 1000, 620);
    expect(l2.layoutMode).toBe("bridge");
    expect(l2.nodes[0].x).toBeLessThan(l2.nodes[1].x);
    expect(l2.nodes[0].y).toBe(l2.nodes[1].y);

    const g3 = computeVisibleGraph(MANIFEST, new Set(["cpu.0", "gpu.0", "storage.nvme0"]));
    const l3 = computeIsometricLayout(g3, 1000, 620);
    expect(l3.layoutMode).toBe("bridge");
    expect(l3.nodes[1].y).toBeLessThan(l3.nodes[0].y);
  });

  it("places compute above memory above storage in board mode without overlapping", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(MANIFEST.nodes.map((n) => n.id)));
    const layout = computeIsometricLayout(g, 1000, 620);
    const byId = Object.fromEntries(layout.nodes.map((n) => [n.node.id, n]));
    expect(byId["gpu.0"].y).toBeLessThan(byId["mem.ram"].y);
    expect(byId["mem.ram"].y).toBeLessThan(byId["storage.nvme0"].y);
    expect(byId["gpu.0"].x).not.toBe(byId["gpu.1"].x);
  });
});
