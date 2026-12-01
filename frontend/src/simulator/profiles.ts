import type {
  EdgeFlow,
  LoadTier,
  NodeMetrics,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";

export interface SimProfile {
  id: string;
  name: string;
  subtitle: string;
  manifest: TopologyManifest;
}

function tier(pct: number): LoadTier {
  if (pct >= 85) return "critical";
  if (pct >= 65) return "elevated";
  if (pct >= 5) return "nominal";
  return "idle";
}

function wave(tick: number, base: number, amp: number, phase: number): number {
  return Math.max(0, Math.min(100, Math.round((base + Math.sin(tick * 0.45 + phase) * amp) * 10) / 10));
}

export const SIM_PROFILES: SimProfile[] = [
  {
    id: "apple-m1",
    name: "Apple M1 (16GB UMA)",
    subtitle: "Unified Memory · 4E/4P CPU · 8-Core GPU · ANE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Darwin", arch: "arm64", hostname: "m1-pro-sim", cpu_model: "Apple M1", is_unified_memory: true },
      nodes: [
        { id: "cpu.e_cluster", kind: "cpu", label: "M1 E-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 2064 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "cpu.p_cluster", kind: "cpu", label: "M1 P-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 3204 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "M1 8-Core GPU", vendor: "apple", specs: { cores: 8, peak_mhz: 1278 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "npu.0", kind: "npu", label: "Apple Neural Engine", vendor: "apple", specs: { cores: 16 }, capabilities: ["utilization", "power"] },
        { id: "mem.uma", kind: "memory", label: "Unified Memory (16 GB)", vendor: "apple", specs: { capacity_gb: 16 }, capabilities: ["utilization", "memory", "power"] },
        { id: "storage.nvme0", kind: "storage", label: "Apple Fabric NVMe", vendor: "apple", specs: {}, capabilities: ["io"] },
        { id: "net.en0", kind: "network", label: "Wi-Fi 6 (en0)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.ecpu_uma", source: "cpu.e_cluster", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.pcpu_uma", source: "cpu.p_cluster", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.gpu_uma", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.npu_uma", source: "npu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.uma_ssd", source: "mem.uma", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.uma_net", source: "mem.uma", target: "net.en0", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
  {
    id: "apple-m4-max",
    name: "Apple M4 Max (64GB UMA)",
    subtitle: "Unified Memory · 4E/12P CPU · 40-Core GPU · ANE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Darwin", arch: "arm64", hostname: "m4-max-sim", cpu_model: "Apple M4 Max", is_unified_memory: true },
      nodes: [
        { id: "cpu.e_cluster", kind: "cpu", label: "M4 Max E-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 2892 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "cpu.p_cluster", kind: "cpu", label: "M4 Max P-Cluster", vendor: "apple", specs: { cores: 12, peak_mhz: 4404 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "M4 Max 40-Core GPU", vendor: "apple", specs: { cores: 40, peak_mhz: 1470 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "npu.0", kind: "npu", label: "Neural Engine 16C", vendor: "apple", specs: { cores: 16 }, capabilities: ["utilization", "power"] },
        { id: "mem.uma", kind: "memory", label: "Unified Memory (64 GB)", vendor: "apple", specs: { capacity_gb: 64 }, capabilities: ["utilization", "memory", "power"] },
        { id: "storage.nvme0", kind: "storage", label: "NVMe SSD (2 TB)", vendor: "apple", specs: {}, capabilities: ["io"] },
        { id: "net.en0", kind: "network", label: "10GbE / Wi-Fi 6E", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.ecpu_uma", source: "cpu.e_cluster", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.pcpu_uma", source: "cpu.p_cluster", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.gpu_uma", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.npu_uma", source: "npu.0", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.uma_ssd", source: "mem.uma", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.uma_net", source: "mem.uma", target: "net.en0", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
  {
    id: "linux-dual-4090",
    name: "Linux AI Workstation (Dual RTX 4090)",
    subtitle: "Ryzen 16C · 2× RTX 4090 (48GB VRAM) · 128GB RAM",
    manifest: {
      schema_version: "1.0",
      host: { os: "Linux", arch: "x86_64", hostname: "ai-rig-01", cpu_model: "AMD Ryzen 9 7950X", is_unified_memory: false },
      nodes: [
        { id: "cpu.0", kind: "cpu", label: "Ryzen 9 7950X (16C)", vendor: "amd", specs: { cores: 16, peak_mhz: 5700 }, capabilities: ["utilization", "freq", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "RTX 4090 #0", vendor: "nvidia", specs: { index: 0 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.1", kind: "gpu", label: "RTX 4090 #1", vendor: "nvidia", specs: { index: 1 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "mem.ram", kind: "memory", label: "System RAM (128 GB)", vendor: "generic", specs: { capacity_gb: 128 }, capabilities: ["utilization", "memory"] },
        { id: "mem.vram.0", kind: "memory", label: "GPU 0 VRAM (24 GB)", vendor: "nvidia", specs: { capacity_gb: 24, gpu_index: 0 }, capabilities: ["utilization", "memory"] },
        { id: "mem.vram.1", kind: "memory", label: "GPU 1 VRAM (24 GB)", vendor: "nvidia", specs: { capacity_gb: 24, gpu_index: 1 }, capabilities: ["utilization", "memory"] },
        { id: "storage.nvme0", kind: "storage", label: "Gen4 NVMe (nvme0n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "net.eth0", kind: "network", label: "10GbE (eth0)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.cpu_ram", source: "cpu.0", target: "mem.ram", bus_type: "dram", label: "DDR5 DRAM" },
        { id: "e.cpu_gpu0", source: "cpu.0", target: "gpu.0", bus_type: "pcie", label: "PCIe 4.0 x16" },
        { id: "e.cpu_gpu1", source: "cpu.0", target: "gpu.1", bus_type: "pcie", label: "PCIe 4.0 x16" },
        { id: "e.gpu0_vram0", source: "gpu.0", target: "mem.vram.0", bus_type: "fabric", label: "GDDR6X 1TB/s" },
        { id: "e.gpu1_vram1", source: "gpu.1", target: "mem.vram.1", bus_type: "fabric", label: "GDDR6X 1TB/s" },
        { id: "e.ram_ssd", source: "mem.ram", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_net", source: "mem.ram", target: "net.eth0", bus_type: "network", label: "10GbE I/O" },
      ],
    },
  },
  {
    id: "cloud-cpu-32",
    name: "Cloud Compute Node (32-Core)",
    subtitle: "32-Core CPU · 64GB RAM · Dual NVMe · 10GbE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Linux", arch: "x86_64", hostname: "prod-worker-04", cpu_model: "AMD EPYC 9354", is_unified_memory: false },
      nodes: [
        { id: "cpu.0", kind: "cpu", label: "EPYC 32-Core CPU", vendor: "amd", specs: { cores: 32, peak_mhz: 3800 }, capabilities: ["utilization", "freq"] },
        { id: "mem.ram", kind: "memory", label: "System RAM (64 GB)", vendor: "generic", specs: { capacity_gb: 64 }, capabilities: ["utilization", "memory"] },
        { id: "storage.nvme0", kind: "storage", label: "NVMe Root (nvme0n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "storage.nvme1", kind: "storage", label: "NVMe Data (nvme1n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "net.ens3", kind: "network", label: "10GbE (ens3)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.cpu_ram", source: "cpu.0", target: "mem.ram", bus_type: "dram", label: "DRAM Bus" },
        { id: "e.ram_nvme0", source: "mem.ram", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_nvme1", source: "mem.ram", target: "storage.nvme1", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_net", source: "mem.ram", target: "net.ens3", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
];

export function generateProfileSnapshot(profileId: string, tick: number): TelemetrySnapshot {
  const profile = SIM_PROFILES.find((p) => p.id === profileId) ?? SIM_PROFILES[0];
  const nodes: Record<string, NodeMetrics> = {};
  const edges: Record<string, EdgeFlow> = {};

  profile.manifest.nodes.forEach((node, idx) => {
    const phase = idx * 0.9;
    if (node.kind === "storage" || node.kind === "network") {
      const read = Math.round((node.kind === "storage" ? 180 : 32) * (0.4 + 0.6 * Math.abs(Math.sin(tick * 0.35 + phase))) * 10) / 10;
      const write = Math.round(read * 0.45 * 10) / 10;
      const act = Math.min(100, ((read + write) / (node.kind === "storage" ? 500 : 100)) * 100);
      nodes[node.id] = { read_mb_s: read, write_mb_s: write, tier: tier(act) };
    } else if (node.kind === "memory") {
      const cap = Number(node.specs.capacity_gb ?? 16);
      const pct = wave(tick, node.id.includes("vram") ? 78 : 62, 12, phase);
      nodes[node.id] = {
        utilization_pct: pct,
        used_gb: Math.round((cap * pct) / 10) / 10,
        total_gb: cap,
        swap_used_gb: node.id.includes("vram") ? null : 0.4,
        power_watts: node.capabilities.includes("power") ? 2.1 : null,
        tier: tier(pct),
      };
    } else {
      const base = node.kind === "gpu" ? 82 : node.kind === "npu" ? 38 : 54;
      const pct = wave(tick, base, 16, phase);
      const peak = Number(node.specs.peak_mhz ?? 2400);
      nodes[node.id] = {
        utilization_pct: pct,
        freq_mhz: node.capabilities.includes("freq") ? Math.round(peak * (0.45 + 0.55 * (pct / 100))) : null,
        power_watts: node.capabilities.includes("power") ? Math.round((node.vendor === "nvidia" ? 320 : 14) * (pct / 100) * 10) / 10 : null,
        temp_c: node.capabilities.includes("temp") ? Math.round((46 + pct * 0.34) * 10) / 10 : null,
        tier: tier(pct),
      };
    }
  });

  for (const edge of profile.manifest.edges) {
    const src = nodes[edge.source];
    const dst = nodes[edge.target];
    const throughput = dst?.read_mb_s != null ? Math.round(((dst.read_mb_s ?? 0) + (dst.write_mb_s ?? 0)) * 10) / 10 : null;
    const act = throughput != null
      ? Math.min(100, (throughput / (edge.bus_type === "network" ? 100 : 500)) * 100)
      : Math.max(src?.utilization_pct ?? 0, (dst?.utilization_pct ?? 0) * 0.5);
    edges[edge.id] = {
      activity_pct: Math.round(act * 10) / 10,
      throughput_mb_s: throughput,
      direction: "bidirectional",
      tier: tier(act),
    };
  }

  return {
    schema_version: "1.0",
    timestamp: new Date().toISOString(),
    sys_power_watts: profile.id === "linux-dual-4090" ? 685.0 : 29.4,
    fan_rpm: profile.id === "cloud-cpu-32" ? null : 2150,
    thermal_throttle: false,
    nodes,
    edges,
    top_processes: [
      { pid: 4102, name: "python3 (mlx/torch)", cpu_pct: 142.0, memory_mb: 8420 },
      { pid: 1844, name: "ollama-runner", cpu_pct: 36.5, memory_mb: 3120 },
    ],
    training_step: null,
  };
}
