import React from "react";
import type {
  AnomalyEvent,
  DrawerTab,
  LoadTier,
  SubsystemId,
  TelemetryFrame,
  TelemetryHistory,
} from "../types/telemetry";
import { TIER_PALETTES } from "./ComponentNode";

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  selectedId: SubsystemId;
  frame: TelemetryFrame;
  history: TelemetryHistory;
  anomalies: AnomalyEvent[];
  onClearAnomalies: () => void;
}

const HOOK_SNIPPET = `import urllib.request, json

urllib.request.urlopen(urllib.request.Request(
  "http://127.0.0.1:8765/api/training/step",
  data=json.dumps({
    "run_name": "mlx-lora-qwen7b",
    "step": step,
    "data_load_ms": dl_ms,
    "forward_backward_ms": fw_ms,
    "optimizer_sync_ms": sync_ms,
    "tokens_per_sec": tps,
  }).encode(),
  headers={"Content-Type": "application/json"}
))`;

interface SparklineProps {
  values: number[];
  color: string;
  unit: string;
  minMax?: number;
}

const Sparkline: React.FC<SparklineProps> = ({ values, color, unit, minMax = 100 }) => {
  const safeVals = values.length >= 2 ? values : [0, values[0] ?? 0];
  const w = 296;
  const h = 72;
  const max = Math.max(minMax, ...safeVals, 1);

  const pts = safeVals.map((v, i) => {
    const x = (i / (safeVals.length - 1)) * w;
    const y = h - (v / max) * (h - 10) - 5;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(" ")} ${w},${h}`;
  const peak = Math.max(...safeVals);
  const avg = safeVals.reduce((a, b) => a + b, 0) / safeVals.length;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-300">
          60s Rolling Trend ({values.length}s)
        </span>
        <span className="font-mono-tabular text-xs text-slate-400">
          AVG {avg.toFixed(1)} • PEAK{" "}
          <strong className="text-slate-100">
            {peak.toFixed(1)}
            {unit}
          </strong>
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[72px] w-full overflow-visible">
        <line x1="0" y1={h * 0.25} x2={w} y2={h * 0.25} stroke="#1e293b" strokeDasharray="3 3" />
        <line x1="0" y1={h * 0.65} x2={w} y2={h * 0.65} stroke="#1e293b" strokeDasharray="3 3" />
        <polygon points={area} fill={color} fillOpacity={0.16} />
        <polyline
          points={pts.join(" ")}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};

function getSubsystemView(
  id: SubsystemId,
  frame: TelemetryFrame,
  history: TelemetryHistory,
): {
  title: string;
  tier: LoadTier;
  series: number[];
  unit: string;
  minMax: number;
  rows: Array<[string, string]>;
} {
  switch (id) {
    case "gpu":
      return {
        title: "Apple 8-Core GPU (Metal)",
        tier: frame.gpu.tier,
        series: history.gpu,
        unit: "%",
        minMax: 100,
        rows: [
          ["Scaled Util", `${frame.gpu.utilization_pct.toFixed(1)}%`],
          [
            "Active Duty",
            frame.gpu.active_utilization_pct != null
              ? `${frame.gpu.active_utilization_pct.toFixed(1)}%`
              : "N/A",
          ],
          ["Frequency", `${frame.gpu.freq_mhz} MHz`],
          ["Power Draw", `${frame.gpu.power_watts.toFixed(2)} W`],
          ["VRAM In-Use", `${(frame.memory.gpu_in_use_gb ?? 0).toFixed(2)} GB`],
          ["VRAM Allocated", `${(frame.memory.gpu_alloc_gb ?? 0).toFixed(2)} GB`],
          [
            "GPU Temp",
            frame.gpu.temp_c !== null ? `${frame.gpu.temp_c.toFixed(1)} °C` : "N/A (M1 SMC)",
          ],
        ],
      };
    case "p_cluster":
      return {
        title: "P-Cluster (4× Firestorm)",
        tier: frame.p_cluster.tier,
        series: history.p_cluster,
        unit: "%",
        minMax: 100,
        rows: [
          ["Scaled Util", `${frame.p_cluster.utilization_pct.toFixed(1)}%`],
          [
            "Active Duty",
            frame.p_cluster.active_utilization_pct != null
              ? `${frame.p_cluster.active_utilization_pct.toFixed(1)}%`
              : "N/A",
          ],
          ["Frequency", `${frame.p_cluster.freq_mhz} MHz`],
          ["Power (est.)", `${frame.p_cluster.power_watts.toFixed(2)} W`],
          [
            "CPU Die Temp",
            frame.p_cluster.temp_c !== null
              ? `${frame.p_cluster.temp_c.toFixed(1)} °C`
              : "N/A",
          ],
        ],
      };
    case "e_cluster":
      return {
        title: "E-Cluster (4× Icestorm)",
        tier: frame.e_cluster.tier,
        series: history.e_cluster,
        unit: "%",
        minMax: 100,
        rows: [
          ["Scaled Util", `${frame.e_cluster.utilization_pct.toFixed(1)}%`],
          [
            "Active Duty",
            frame.e_cluster.active_utilization_pct != null
              ? `${frame.e_cluster.active_utilization_pct.toFixed(1)}%`
              : "N/A",
          ],
          ["Frequency", `${frame.e_cluster.freq_mhz} MHz`],
          ["Power (est.)", `${frame.e_cluster.power_watts.toFixed(2)} W`],
          [
            "CPU Die Temp",
            frame.e_cluster.temp_c !== null
              ? `${frame.e_cluster.temp_c.toFixed(1)} °C`
              : "N/A",
          ],
        ],
      };
    case "ane":
      return {
        title: "Apple Neural Engine (16-Core)",
        tier: frame.ane_tier,
        series: history.ane,
        unit: "W",
        minMax: 6,
        rows: [
          ["Power Draw", `${frame.ane_power_watts.toFixed(2)} W`],
          ["Load Tier", frame.ane_tier.toUpperCase()],
        ],
      };
    case "slc":
      return {
        title: "SLC / Unified Memory Fabric",
        tier: frame.memory.tier,
        series: history.soc_power,
        unit: "W",
        minMax: 25,
        rows: [
          ["SoC Package Power", `${frame.soc_power_watts.toFixed(2)} W`],
          [
            "System / Wall Power",
            frame.sys_power_watts != null ? `${frame.sys_power_watts.toFixed(2)} W` : "N/A",
          ],
          ["DRAM Power", `${frame.memory.power_watts.toFixed(2)} W`],
          ["Bus Speed", "Visual Proxy (SoC W + UMA)"],
        ],
      };
    case "memory":
      return {
        title: "Unified Memory (16 GB UMA)",
        tier: frame.memory.tier,
        series: history.memory,
        unit: "%",
        minMax: 100,
        rows: [
          [
            "Used / Total",
            `${frame.memory.used_gb.toFixed(2)} / ${frame.memory.total_gb.toFixed(0)} GB`,
          ],
          ["Memory Pressure", `${frame.memory.pressure_pct.toFixed(1)}%`],
          ["Swap Used", `${frame.memory.swap_used_gb.toFixed(2)} GB`],
          ["GPU In-Use / Alloc", `${(frame.memory.gpu_in_use_gb ?? 0).toFixed(2)} / ${(frame.memory.gpu_alloc_gb ?? 0).toFixed(2)} GB`],
          ["DRAM Power", `${frame.memory.power_watts.toFixed(2)} W`],
        ],
      };
    case "ssd_ctrl":
    case "nand":
      return {
        title: id === "ssd_ctrl" ? "NVMe SSD Controller" : "NAND Flash SSD Array",
        tier: frame.ssd.tier,
        series: history.ssd,
        unit: " MB/s",
        minMax: 500,
        rows: [
          ["Read Throughput", `${frame.ssd.read_mb_s.toFixed(1)} MB/s`],
          ["Write Throughput", `${frame.ssd.write_mb_s.toFixed(1)} MB/s`],
          [
            "Combined NVMe",
            `${(frame.ssd.read_mb_s + frame.ssd.write_mb_s).toFixed(1)} MB/s`,
          ],
        ],
      };
    case "io_complex":
      return {
        title: "Thunderbolt 4 / Wi-Fi / BT",
        tier: frame.network.tier,
        series: history.network,
        unit: " MB/s",
        minMax: 50,
        rows: [
          ["Network RX", `${frame.network.read_mb_s.toFixed(2)} MB/s`],
          ["Network TX", `${frame.network.write_mb_s.toFixed(2)} MB/s`],
          [
            "Combined Net",
            `${(frame.network.read_mb_s + frame.network.write_mb_s).toFixed(2)} MB/s`,
          ],
        ],
      };
  }
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  open,
  onClose,
  tab,
  onTabChange,
  selectedId,
  frame,
  history,
  anomalies,
  onClearAnomalies,
}) => {
  if (!open) return null;

  const view = getSubsystemView(selectedId, frame, history);
  const palette = TIER_PALETTES[view.tier];
  const procs = frame.top_processes ?? [];
  const train = frame.training_step;

  return (
    <aside
      aria-label="Telemetry Inspector Drawer"
      className="flex h-full w-full shrink-0 flex-col border-t border-slate-800/90 bg-[#0d1322]/95 backdrop-blur-md lg:w-[360px] lg:border-t-0 lg:border-l"
    >
      {/* Tab Bar */}
      <div className="flex items-center justify-between gap-1 border-b border-slate-800 bg-[#111827]/80 p-1.5">
        <div className="grid flex-1 grid-cols-4 gap-1" role="tablist">
          {(
            [
              ["inspector", "Inspect"],
              ["anomalies", "Alerts"],
              ["processes", "Procs"],
              ["training", "Hook"],
            ] as Array<[DrawerTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={`cursor-pointer rounded-lg py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                tab === id
                  ? "bg-cyan-500/20 font-semibold text-cyan-200"
                  : "font-medium text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
              {id === "anomalies" && anomalies.length > 0 && (
                <span className="ml-1 rounded bg-red-500/25 px-1 text-red-300">
                  {anomalies.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector drawer"
          className="cursor-pointer rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          ✕
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "inspector" && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-50">{view.title}</h2>
                <p className="text-xs text-slate-400">
                  Click any 3D silicon block to inspect
                </p>
              </div>
              <span
                className="font-mono-tabular shrink-0 rounded-md px-2 py-0.5 text-xs font-bold"
                style={{
                  backgroundColor: `${palette.accent}25`,
                  color: palette.accentSoft,
                  border: `1px solid ${palette.accent}55`,
                }}
              >
                {palette.symbol} {palette.shortLabel}
              </span>
            </div>

            <Sparkline
              values={view.series}
              color={palette.accentSoft}
              unit={view.unit}
              minMax={view.minMax}
            />

            <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-[#111827]">
              {view.rows.map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-center justify-between px-3.5 py-2 text-xs"
                >
                  <span className="text-slate-400">{label}</span>
                  <span className="font-mono-tabular font-semibold text-slate-100">
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "anomalies" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-50">
                Anomaly & Threshold Log
              </h2>
              {anomalies.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAnomalies}
                  className="cursor-pointer text-xs text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
            {anomalies.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs text-slate-400">
                No threshold violations detected yet. Thermal throttles, swap cliffs
                (&ge;2 GB), and GPU saturation events appear here.
              </div>
            ) : (
              <div className="space-y-2">
                {anomalies.map((item) => {
                  const p = TIER_PALETTES[item.level];
                  return (
                    <div
                      key={item.id}
                      className="space-y-1 rounded-xl border p-3 text-xs"
                      style={{
                        borderColor: `${p.accent}55`,
                        backgroundColor: `${p.accent}14`,
                      }}
                    >
                      <div className="font-mono-tabular flex items-center justify-between">
                        <span style={{ color: p.accentSoft }} className="font-bold">
                          {p.symbol} {item.subsystem.toUpperCase()}
                        </span>
                        <span className="text-slate-400">{item.timestamp}</span>
                      </div>
                      <p className="text-slate-200">{item.message}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "processes" && (
          <>
            <div>
              <h2 className="text-sm font-semibold text-slate-50">
                Top Active Processes
              </h2>
              <p className="text-xs text-slate-400">
                Sampled every 3s via psutil (&lt;0.3% CPU overhead)
              </p>
            </div>
            {procs.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs text-slate-400">
                Waiting for next process sample...
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-[#111827]">
                {procs.map((p) => (
                  <div
                    key={`${p.pid}-${p.name}`}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-100">
                        {p.name}
                      </div>
                      <div className="font-mono-tabular text-slate-400">
                        PID {p.pid}
                      </div>
                    </div>
                    <div className="font-mono-tabular shrink-0 text-right">
                      <div className="font-semibold text-cyan-300">
                        {p.cpu_pct.toFixed(1)}% CPU
                      </div>
                      <div className="text-slate-400">
                        {p.memory_mb >= 1024
                          ? `${(p.memory_mb / 1024).toFixed(2)} GB`
                          : `${p.memory_mb.toFixed(0)} MB`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "training" && (
          <>
            <div>
              <h2 className="text-sm font-semibold text-slate-50">
                Training Step Travel-Time Hook
              </h2>
              <p className="text-xs text-slate-400">
                POST real DataLoader → Compute → Sync timings from MLX or PyTorch MPS.
              </p>
            </div>

            {train && (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-cyan-500/35 bg-[#111827]">
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">Active Run</span>
                  <span className="font-mono-tabular font-semibold text-cyan-300">
                    {train.run_name} (#{train.step})
                  </span>
                </div>
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">DataLoad (Disk → UMA)</span>
                  <span className="font-mono-tabular font-semibold text-slate-100">
                    {train.data_load_ms} ms
                  </span>
                </div>
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">GPU Fwd / Bwd</span>
                  <span className="font-mono-tabular font-semibold text-amber-300">
                    {train.forward_backward_ms} ms
                  </span>
                </div>
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">Optimizer / UMA Sync</span>
                  <span className="font-mono-tabular font-semibold text-emerald-300">
                    {train.optimizer_sync_ms} ms
                  </span>
                </div>
                {train.tokens_per_sec != null && (
                  <div className="flex justify-between px-3.5 py-2 text-xs">
                    <span className="text-slate-400">Throughput</span>
                    <span className="font-mono-tabular font-semibold text-cyan-200">
                      {train.tokens_per_sec} tok/s
                    </span>
                  </div>
                )}
              </div>
            )}

            <pre className="font-mono-tabular overflow-x-auto rounded-xl border border-slate-800 bg-[#090d16] p-3 text-xs leading-relaxed text-cyan-200">
              {HOOK_SNIPPET}
            </pre>
            <p className="text-xs text-slate-400">
              Auto-expires after 10s when training finishes. See{" "}
              <code className="text-slate-200">examples/training_hook.py</code>.
            </p>
          </>
        )}
      </div>
    </aside>
  );
};
