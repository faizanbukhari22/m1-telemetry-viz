export type LoadTier = "idle" | "nominal" | "elevated" | "critical";

export interface ComputeBlock {
  utilization_pct: number;
  active_utilization_pct?: number | null;
  freq_mhz: number;
  power_watts: number;
  temp_c: number | null;
  tier: LoadTier;
}

export interface MemoryState {
  used_gb: number;
  total_gb: number;
  swap_used_gb: number;
  pressure_pct: number;
  power_watts: number;
  gpu_alloc_gb?: number;
  gpu_in_use_gb?: number;
  tier: LoadTier;
}

export interface IoBusState {
  read_mb_s: number;
  write_mb_s: number;
  tier: LoadTier;
}

export interface ProcessSummary {
  pid: number;
  name: string;
  cpu_pct: number;
  memory_mb: number;
}

export interface TrainingStepMetrics {
  run_name: string;
  step: number;
  data_load_ms: number;
  forward_backward_ms: number;
  optimizer_sync_ms: number;
  tokens_per_sec?: number | null;
  loss?: number | null;
  updated_at: string;
}

export interface TelemetryFrame {
  timestamp: string;
  soc_power_watts: number;
  sys_power_watts?: number | null;
  fan_rpm?: number | null;
  thermal_throttle?: boolean;
  e_cluster: ComputeBlock;
  p_cluster: ComputeBlock;
  gpu: ComputeBlock;
  ane_power_watts: number;
  ane_tier: LoadTier;
  memory: MemoryState;
  ssd: IoBusState;
  network: IoBusState;
  top_processes?: ProcessSummary[];
  training_step?: TrainingStepMetrics | null;
}

export type TelemetryMode = "live" | "simulated";

export type UtilViewMode = "scaled" | "active";

export type SimulatorPresetId = "idle" | "mlx" | "compile" | "swap";

export type ConnectionStatus =
  | "connected"
  | "connecting"
  | "reconnecting"
  | "disconnected";

export type SubsystemId =
  | "p_cluster"
  | "e_cluster"
  | "gpu"
  | "ane"
  | "slc"
  | "ssd_ctrl"
  | "memory"
  | "nand"
  | "io_complex";

export type DrawerTab = "inspector" | "anomalies" | "processes" | "training";

export interface AnomalyEvent {
  id: string;
  timestamp: string;
  level: "elevated" | "critical";
  subsystem: string;
  message: string;
}

export interface TelemetryHistory {
  soc_power: number[];
  p_cluster: number[];
  e_cluster: number[];
  gpu: number[];
  ane: number[];
  memory: number[];
  ssd: number[];
  network: number[];
}
