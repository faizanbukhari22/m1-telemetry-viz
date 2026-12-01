import type {
  LoadTier,
  ProcessSummary,
  TrainingStepMetrics,
} from "./telemetry";

export type { LoadTier, ProcessSummary, TrainingStepMetrics };

export type NodeKind = "cpu" | "gpu" | "npu" | "memory" | "storage" | "network";
export type VendorKind = "apple" | "nvidia" | "amd" | "intel" | "generic";
export type NodeCapability =
  | "utilization"
  | "active_utilization"
  | "freq"
  | "power"
  | "temp"
  | "memory"
  | "io";
export type BusType = "uma" | "dram" | "pcie" | "nvme" | "network" | "fabric";
export type EdgeDirection = "bidirectional" | "src_to_dst" | "dst_to_src";

export interface HostInfo {
  os: string;
  arch: string;
  hostname: string;
  cpu_model: string;
  is_unified_memory: boolean;
}

export interface HardwareNode {
  id: string;
  kind: NodeKind;
  label: string;
  vendor: VendorKind;
  specs: Record<string, string | number>;
  capabilities: NodeCapability[];
}

export interface BusEdge {
  id: string;
  source: string;
  target: string;
  bus_type: BusType;
  label: string;
}

export interface TopologyManifest {
  schema_version: "1.0";
  host: HostInfo;
  nodes: HardwareNode[];
  edges: BusEdge[];
}

export interface NodeMetrics {
  utilization_pct?: number | null;
  active_utilization_pct?: number | null;
  freq_mhz?: number | null;
  power_watts?: number | null;
  temp_c?: number | null;
  used_gb?: number | null;
  total_gb?: number | null;
  swap_used_gb?: number | null;
  read_mb_s?: number | null;
  write_mb_s?: number | null;
  tier: LoadTier;
}

export interface EdgeFlow {
  activity_pct: number;
  throughput_mb_s?: number | null;
  direction: EdgeDirection;
  tier: LoadTier;
}

export interface TelemetrySnapshot {
  schema_version: "1.0";
  timestamp: string;
  sys_power_watts?: number | null;
  fan_rpm?: number | null;
  thermal_throttle: boolean;
  nodes: Record<string, NodeMetrics>;
  edges: Record<string, EdgeFlow>;
  top_processes: ProcessSummary[];
  training_step?: TrainingStepMetrics | null;
}

export type WsEnvelope =
  | { type: "topology"; payload: TopologyManifest }
  | { type: "snapshot"; payload: TelemetrySnapshot };

export type LayoutMode = "hero" | "bridge" | "board";

export interface VisibleEdge {
  id: string;
  source: string;
  target: string;
  kind: "direct" | "bridged";
  label: string;
  viaLabels: string[];
  underlyingEdgeIds: string[];
}

export interface VisibleGraph {
  layoutMode: LayoutMode;
  nodes: HardwareNode[];
  edges: VisibleEdge[];
}

export interface PositionedNode {
  node: HardwareNode;
  x: number;
  y: number;
  scale: number;
}

export interface LayoutResult {
  layoutMode: LayoutMode;
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: VisibleEdge[];
}
