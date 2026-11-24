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
  tier: LoadTier;
}

export interface IoBusState {
  read_mb_s: number;
  write_mb_s: number;
  tier: LoadTier;
}

export interface TelemetryFrame {
  timestamp: string;
  soc_power_watts: number;
  e_cluster: ComputeBlock;
  p_cluster: ComputeBlock;
  gpu: ComputeBlock;
  ane_power_watts: number;
  ane_tier: LoadTier;
  memory: MemoryState;
  ssd: IoBusState;
  network: IoBusState;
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
