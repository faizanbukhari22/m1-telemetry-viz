import type {
  LoadTier,
  SimulatorPresetId,
  TelemetryFrame,
} from "../types/telemetry";

export interface PresetDefinition {
  id: SimulatorPresetId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SIMULATOR_PRESETS: PresetDefinition[] = [
  {
    id: "mlx",
    label: "MLX Fine-Tune",
    shortLabel: "MLX",
    description: "8-core GPU + ANE saturated, active Training Step Hook",
  },
  {
    id: "idle",
    label: "Idle",
    shortLabel: "IDLE",
    description: "Desktop idle, E-cores handling background daemons",
  },
  {
    id: "compile",
    label: "Heavy Compile",
    shortLabel: "COMPILE",
    description: "All 4 P-cores + 4 E-cores pegged, thermal throttle active",
  },
  {
    id: "swap",
    label: "Swap Thrash",
    shortLabel: "SWAP",
    description: "Unified Memory exhausted, heavy NVMe swap paging + GPU starvation",
  },
];

function classifyCompute(util: number, temp: number | null): LoadTier {
  if (util >= 85 || (temp !== null && temp >= 85)) return "critical";
  if (util >= 60 || (temp !== null && temp > 75)) return "elevated";
  if (util >= 15) return "nominal";
  return "idle";
}

function classifyAne(watts: number): LoadTier {
  if (watts >= 5.0) return "critical";
  if (watts >= 2.0) return "elevated";
  if (watts >= 0.2) return "nominal";
  return "idle";
}

function classifyMemory(pressure: number, swapGb: number): LoadTier {
  if (pressure >= 85 || swapGb >= 2.0) return "critical";
  if (pressure >= 70 || swapGb > 0.5) return "elevated";
  if (pressure >= 50 || swapGb > 0.0) return "nominal";
  return "idle";
}

function classifySsd(r: number, w: number): LoadTier {
  const total = r + w;
  if (total >= 2000) return "critical";
  if (total >= 500) return "elevated";
  if (total >= 20) return "nominal";
  return "idle";
}

function classifyNet(r: number, w: number): LoadTier {
  const total = r + w;
  if (total >= 100) return "critical";
  if (total >= 25) return "elevated";
  if (total >= 1) return "nominal";
  return "idle";
}

function wave(tick: number, period: number, amplitude: number, phase = 0): number {
  return Math.sin(((tick + phase) / period) * Math.PI * 2) * amplitude;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function deriveActiveUtil(scaledPct: number, freqMhz: number, maxFreqMhz: number): number {
  if (freqMhz <= 0) return scaledPct;
  return round1(Math.min(100, scaledPct * (maxFreqMhz / freqMhz)));
}

export function generatePresetFrame(
  preset: SimulatorPresetId,
  tick: number,
): TelemetryFrame {
  const timestamp = new Date().toISOString();

  if (preset === "idle") {
    const eUtil = round1(8.2 + wave(tick, 9, 2.4));
    const pUtil = round1(2.1 + wave(tick, 11, 1.1, 2));
    const gpuUtil = round1(4.5 + wave(tick, 13, 1.8, 4));
    const cpuTemp = round1(39.4 + wave(tick, 15, 0.8));
    const gpuTemp = round1(37.2 + wave(tick, 17, 0.6));
    const ePower = round2(0.28 + wave(tick, 9, 0.05));
    const pPower = round2(0.14 + wave(tick, 11, 0.03));
    const gpuPower = round2(0.11 + wave(tick, 13, 0.02));
    const anePower = 0.0;
    const ramPower = round2(0.18 + wave(tick, 10, 0.02));
    const ssdR = round1(3.2 + Math.abs(wave(tick, 8, 2.5)));
    const ssdW = round1(1.8 + Math.abs(wave(tick, 12, 1.4)));
    const netR = round1(0.24 + Math.abs(wave(tick, 7, 0.18)));
    const netW = round1(0.08 + Math.abs(wave(tick, 9, 0.06)));
    const pressure = round1(36.0 + wave(tick, 20, 1.5));
    const swap = 0.0;
    const eFreq = Math.round(972 + wave(tick, 9, 120));
    const pFreq = Math.round(600 + Math.abs(wave(tick, 11, 180)));
    const gpuFreq = 396;
    const socW = round2(ePower + pPower + gpuPower + anePower + ramPower + 0.35);

    return {
      timestamp,
      soc_power_watts: socW,
      sys_power_watts: round2(socW + 7.2),
      fan_rpm: 0,
      thermal_throttle: false,
      e_cluster: {
        utilization_pct: eUtil,
        active_utilization_pct: deriveActiveUtil(eUtil, eFreq, 2064),
        freq_mhz: eFreq,
        power_watts: ePower,
        temp_c: cpuTemp,
        tier: classifyCompute(eUtil, cpuTemp),
      },
      p_cluster: {
        utilization_pct: pUtil,
        active_utilization_pct: deriveActiveUtil(pUtil, pFreq, 3204),
        freq_mhz: pFreq,
        power_watts: pPower,
        temp_c: cpuTemp,
        tier: classifyCompute(pUtil, cpuTemp),
      },
      gpu: {
        utilization_pct: gpuUtil,
        active_utilization_pct: deriveActiveUtil(gpuUtil, gpuFreq, 1278),
        freq_mhz: gpuFreq,
        power_watts: gpuPower,
        temp_c: gpuTemp,
        tier: classifyCompute(gpuUtil, gpuTemp),
      },
      ane_power_watts: anePower,
      ane_tier: classifyAne(anePower),
      memory: {
        used_gb: round2(6.4 + wave(tick, 20, 0.15)),
        total_gb: 16.0,
        swap_used_gb: swap,
        pressure_pct: pressure,
        power_watts: ramPower,
        gpu_alloc_gb: 1.4,
        gpu_in_use_gb: 0.42,
        tier: classifyMemory(pressure, swap),
      },
      ssd: { read_mb_s: ssdR, write_mb_s: ssdW, tier: classifySsd(ssdR, ssdW) },
      network: { read_mb_s: netR, write_mb_s: netW, tier: classifyNet(netR, netW) },
      top_processes: [
        { pid: 412, name: "WindowServer", cpu_pct: 6.2, memory_mb: 520 },
        { pid: 615, name: "Finder", cpu_pct: 0.8, memory_mb: 180 },
        { pid: 41902, name: "uvicorn", cpu_pct: 0.2, memory_mb: 64 },
        { pid: 41905, name: "macmon", cpu_pct: 0.3, memory_mb: 15 },
      ],
      training_step: null,
    };
  }

  if (preset === "mlx") {
    const eUtil = round1(28.0 + wave(tick, 8, 5.0));
    const pUtil = round1(42.0 + wave(tick, 7, 7.5, 1));
    const gpuUtil = round1(94.5 + wave(tick, 6, 3.2, 3));
    const cpuTemp = round1(74.5 + wave(tick, 14, 2.0));
    const gpuTemp = round1(86.4 + wave(tick, 10, 2.2, 2));
    const ePower = round2(0.85 + wave(tick, 8, 0.12));
    const pPower = round2(3.6 + wave(tick, 7, 0.45));
    const gpuPower = round2(10.8 + wave(tick, 6, 0.65));
    const anePower = round2(3.4 + wave(tick, 9, 0.75, 1));
    const ramPower = round2(2.45 + wave(tick, 6, 0.25));
    const ssdR = round1(165.0 + wave(tick, 10, 65.0));
    const ssdW = round1(24.0 + Math.abs(wave(tick, 12, 14.0)));
    const netR = round1(14.5 + wave(tick, 11, 5.0));
    const netW = round1(4.2 + wave(tick, 9, 1.5));
    const pressure = round1(81.5 + wave(tick, 14, 2.5));
    const swap = round2(0.42 + Math.abs(wave(tick, 18, 0.08)));
    const eFreq = Math.round(1750 + wave(tick, 8, 120));
    const pFreq = Math.round(2850 + wave(tick, 7, 160));
    const socW = round2(ePower + pPower + gpuPower + anePower + ramPower + 1.1);

    return {
      timestamp,
      soc_power_watts: socW,
      sys_power_watts: round2(socW + 8.4),
      fan_rpm: Math.round(2820 + wave(tick, 12, 140)),
      thermal_throttle: false,
      e_cluster: {
        utilization_pct: eUtil,
        active_utilization_pct: deriveActiveUtil(eUtil, eFreq, 2064),
        freq_mhz: eFreq,
        power_watts: ePower,
        temp_c: cpuTemp,
        tier: classifyCompute(eUtil, cpuTemp),
      },
      p_cluster: {
        utilization_pct: pUtil,
        active_utilization_pct: deriveActiveUtil(pUtil, pFreq, 3204),
        freq_mhz: pFreq,
        power_watts: pPower,
        temp_c: cpuTemp,
        tier: classifyCompute(pUtil, cpuTemp),
      },
      gpu: {
        utilization_pct: Math.min(100, gpuUtil),
        active_utilization_pct: Math.min(100, round1(gpuUtil + 2.0)),
        freq_mhz: 1278,
        power_watts: gpuPower,
        temp_c: gpuTemp,
        tier: classifyCompute(gpuUtil, gpuTemp),
      },
      ane_power_watts: anePower,
      ane_tier: classifyAne(anePower),
      memory: {
        used_gb: round2(13.9 + wave(tick, 14, 0.3)),
        total_gb: 16.0,
        swap_used_gb: swap,
        pressure_pct: pressure,
        power_watts: ramPower,
        gpu_alloc_gb: 10.6,
        gpu_in_use_gb: round2(9.2 + wave(tick, 10, 0.25)),
        tier: classifyMemory(pressure, swap),
      },
      ssd: { read_mb_s: ssdR, write_mb_s: ssdW, tier: classifySsd(ssdR, ssdW) },
      network: { read_mb_s: netR, write_mb_s: netW, tier: classifyNet(netR, netW) },
      top_processes: [
        { pid: 41820, name: "python3 (mlx_lm.lora)", cpu_pct: 184.2, memory_mb: 9840 },
        { pid: 412, name: "WindowServer", cpu_pct: 14.1, memory_mb: 640 },
        { pid: 41902, name: "uvicorn", cpu_pct: 0.4, memory_mb: 66 },
        { pid: 41905, name: "macmon", cpu_pct: 0.4, memory_mb: 16 },
      ],
      training_step: {
        run_name: "mlx-lora-qwen7b",
        step: 400 + tick,
        data_load_ms: round1(4.2 + Math.abs(wave(tick, 5, 0.9))),
        forward_backward_ms: round1(68.5 + wave(tick, 7, 2.4)),
        optimizer_sync_ms: round1(9.1 + Math.abs(wave(tick, 6, 0.8))),
        tokens_per_sec: round1(42.8 + wave(tick, 8, 1.4)),
        loss: round2(Math.max(0.75, 1.24 - tick * 0.002)),
        updated_at: timestamp,
      },
    };
  }

  if (preset === "compile") {
    const eUtil = round1(88.0 + wave(tick, 7, 6.0));
    const pUtil = round1(95.5 + wave(tick, 5, 2.5, 2));
    const gpuUtil = round1(9.5 + wave(tick, 11, 3.0));
    const cpuTemp = round1(88.4 + wave(tick, 12, 2.2));
    const gpuTemp = round1(64.0 + wave(tick, 14, 1.5));
    const ePower = round2(2.35 + wave(tick, 7, 0.2));
    const pPower = round2(13.8 + wave(tick, 5, 0.75));
    const gpuPower = round2(0.32 + wave(tick, 11, 0.08));
    const anePower = 0.05;
    const ramPower = round2(1.45 + wave(tick, 8, 0.18));
    const ssdR = round1(380.0 + wave(tick, 8, 90.0));
    const ssdW = round1(740.0 + wave(tick, 6, 160.0, 1));
    const netR = round1(38.0 + wave(tick, 9, 14.0));
    const netW = round1(6.5 + wave(tick, 11, 2.5));
    const pressure = round1(66.0 + wave(tick, 12, 3.0));
    const swap = round2(0.25 + Math.abs(wave(tick, 15, 0.1)));
    const socW = round2(ePower + pPower + gpuPower + anePower + ramPower + 0.9);

    return {
      timestamp,
      soc_power_watts: socW,
      sys_power_watts: round2(socW + 8.1),
      fan_rpm: Math.round(3920 + wave(tick, 10, 180)),
      thermal_throttle: true,
      e_cluster: {
        utilization_pct: Math.min(100, eUtil),
        active_utilization_pct: Math.min(100, round1(eUtil + 3.0)),
        freq_mhz: 2064,
        power_watts: ePower,
        temp_c: cpuTemp,
        tier: classifyCompute(eUtil, cpuTemp),
      },
      p_cluster: {
        utilization_pct: Math.min(100, pUtil),
        active_utilization_pct: Math.min(100, round1(pUtil + 1.5)),
        freq_mhz: 2610, // Throttled below 3204 MHz peak
        power_watts: pPower,
        temp_c: cpuTemp,
        tier: classifyCompute(pUtil, cpuTemp),
      },
      gpu: {
        utilization_pct: gpuUtil,
        active_utilization_pct: deriveActiveUtil(gpuUtil, 444, 1278),
        freq_mhz: 444,
        power_watts: gpuPower,
        temp_c: gpuTemp,
        tier: classifyCompute(gpuUtil, gpuTemp),
      },
      ane_power_watts: anePower,
      ane_tier: classifyAne(anePower),
      memory: {
        used_gb: round2(11.8 + wave(tick, 12, 0.45)),
        total_gb: 16.0,
        swap_used_gb: swap,
        pressure_pct: pressure,
        power_watts: ramPower,
        gpu_alloc_gb: 1.8,
        gpu_in_use_gb: 0.6,
        tier: classifyMemory(pressure, swap),
      },
      ssd: { read_mb_s: ssdR, write_mb_s: ssdW, tier: classifySsd(ssdR, ssdW) },
      network: { read_mb_s: netR, write_mb_s: netW, tier: classifyNet(netR, netW) },
      top_processes: [
        { pid: 48112, name: "rustc (8 workers)", cpu_pct: 712.0, memory_mb: 6420 },
        { pid: 48204, name: "ld64.lld", cpu_pct: 54.0, memory_mb: 1920 },
        { pid: 41902, name: "uvicorn", cpu_pct: 0.3, memory_mb: 66 },
        { pid: 41905, name: "macmon", cpu_pct: 0.4, memory_mb: 16 },
      ],
      training_step: null,
    };
  }

  // "swap" — Swap Thrash
  const eUtil = round1(64.0 + wave(tick, 7, 8.0));
  const pUtil = round1(58.0 + wave(tick, 6, 9.0, 2));
  const gpuUtil = round1(24.0 + wave(tick, 4, 14.5)); // Sawtooth starvation
  const cpuTemp = round1(77.0 + wave(tick, 11, 2.5));
  const gpuTemp = round1(68.0 + wave(tick, 13, 1.8));
  const ePower = round2(1.45 + wave(tick, 7, 0.22));
  const pPower = round2(5.2 + wave(tick, 6, 0.65));
  const gpuPower = round2(1.1 + wave(tick, 9, 0.2));
  const anePower = round2(0.12 + Math.abs(wave(tick, 10, 0.05)));
  const ramPower = round2(2.85 + wave(tick, 5, 0.35));
  const ssdR = round1(1420.0 + wave(tick, 5, 240.0));
  const ssdW = round1(1180.0 + wave(tick, 6, 210.0, 2));
  const netR = round1(12.0 + wave(tick, 10, 4.0));
  const netW = round1(115.0 + wave(tick, 8, 22.0));
  const pressure = round1(94.5 + wave(tick, 10, 2.5));
  const swap = round2(5.4 + wave(tick, 14, 0.45));
  const pFreq = Math.round(2890 + wave(tick, 6, 180));
  const socW = round2(ePower + pPower + gpuPower + anePower + ramPower + 1.2);

  return {
    timestamp,
    soc_power_watts: socW,
    sys_power_watts: round2(socW + 7.9),
    fan_rpm: Math.round(2400 + wave(tick, 10, 120)),
    thermal_throttle: false,
    e_cluster: {
      utilization_pct: eUtil,
      active_utilization_pct: Math.min(100, round1(eUtil + 4.0)),
      freq_mhz: 2064,
      power_watts: ePower,
      temp_c: cpuTemp,
      tier: classifyCompute(eUtil, cpuTemp),
    },
    p_cluster: {
      utilization_pct: pUtil,
      active_utilization_pct: deriveActiveUtil(pUtil, pFreq, 3204),
      freq_mhz: pFreq,
      power_watts: pPower,
      temp_c: cpuTemp,
      tier: classifyCompute(pUtil, cpuTemp),
    },
    gpu: {
      utilization_pct: Math.max(2, gpuUtil),
      active_utilization_pct: deriveActiveUtil(Math.max(2, gpuUtil), 792, 1278),
      freq_mhz: 792,
      power_watts: gpuPower,
      temp_c: gpuTemp,
      tier: classifyCompute(gpuUtil, gpuTemp),
    },
    ane_power_watts: anePower,
    ane_tier: classifyAne(anePower),
    memory: {
      used_gb: round2(15.6 + wave(tick, 10, 0.2)),
      total_gb: 16.0,
      swap_used_gb: swap,
      pressure_pct: Math.min(100, pressure),
      power_watts: ramPower,
      gpu_alloc_gb: 11.4,
      gpu_in_use_gb: 8.1,
      tier: classifyMemory(pressure, swap),
    },
    ssd: { read_mb_s: ssdR, write_mb_s: ssdW, tier: classifySsd(ssdR, ssdW) },
    network: { read_mb_s: netR, write_mb_s: netW, tier: classifyNet(netR, netW) },
    top_processes: [
      { pid: 52104, name: "python3 (torch.mps)", cpu_pct: 142.5, memory_mb: 14280 },
      { pid: 0, name: "kernel_task (vm_swap)", cpu_pct: 64.0, memory_mb: 1120 },
      { pid: 41902, name: "uvicorn", cpu_pct: 0.3, memory_mb: 66 },
      { pid: 41905, name: "macmon", cpu_pct: 0.4, memory_mb: 16 },
    ],
    training_step: {
      run_name: "torch-mps-13b",
      step: 15 + tick,
      data_load_ms: round1(248.0 + wave(tick, 5, 32.0)),
      forward_backward_ms: round1(312.4 + wave(tick, 6, 45.0)),
      optimizer_sync_ms: round1(184.2 + wave(tick, 7, 28.0)),
      tokens_per_sec: round1(3.1 + Math.abs(wave(tick, 6, 0.6))),
      loss: 2.41,
      updated_at: timestamp,
    },
  };
}
