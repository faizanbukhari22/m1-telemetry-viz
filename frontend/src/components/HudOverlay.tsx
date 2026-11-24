import React from "react";
import { SIMULATOR_PRESETS } from "../simulator/presets";
import type {
  ConnectionStatus,
  LoadTier,
  SimulatorPresetId,
  SubsystemId,
  TelemetryFrame,
  TelemetryMode,
  UtilViewMode,
} from "../types/telemetry";
import { TIER_PALETTES } from "./ComponentNode";

interface HudOverlayProps {
  frame: TelemetryFrame;
  mode: TelemetryMode;
  onModeChange: (mode: TelemetryMode) => void;
  utilView: UtilViewMode;
  onUtilViewChange: (view: UtilViewMode) => void;
  preset: SimulatorPresetId;
  onPresetChange: (preset: SimulatorPresetId) => void;
  connectionStatus: ConnectionStatus;
  isStale: boolean;
  tickCount: number;
  selectedId: SubsystemId | null;
  onClearSelection: () => void;
}

const TIERS: Array<{ id: LoadTier; label: string }> = [
  { id: "idle", label: "Idle" },
  { id: "nominal", label: "Nominal" },
  { id: "elevated", label: "Elevated" },
  { id: "critical", label: "Critical" },
];

function getInspectorDetails(
  id: SubsystemId,
  frame: TelemetryFrame,
): { title: string; tier: LoadTier; metrics: Array<[string, string]> } {
  switch (id) {
    case "p_cluster":
      return {
        title: "P-Cluster (4× Firestorm)",
        tier: frame.p_cluster.tier,
        metrics: [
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
            "CPU Temp",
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
        metrics: [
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
            "CPU Temp",
            frame.e_cluster.temp_c !== null
              ? `${frame.e_cluster.temp_c.toFixed(1)} °C`
              : "N/A",
          ],
        ],
      };
    case "gpu":
      return {
        title: "Apple 8-Core GPU",
        tier: frame.gpu.tier,
        metrics: [
          ["Scaled Util", `${frame.gpu.utilization_pct.toFixed(1)}%`],
          [
            "Active Duty",
            frame.gpu.active_utilization_pct != null
              ? `${frame.gpu.active_utilization_pct.toFixed(1)}%`
              : "N/A",
          ],
          ["Frequency", `${frame.gpu.freq_mhz} MHz`],
          ["Power", `${frame.gpu.power_watts.toFixed(2)} W`],
          [
            "GPU Temp",
            frame.gpu.temp_c !== null
              ? `${frame.gpu.temp_c.toFixed(1)} °C`
              : "N/A",
          ],
        ],
      };
    case "ane":
      return {
        title: "Apple Neural Engine (16-Core)",
        tier: frame.ane_tier,
        metrics: [
          ["Power Draw", `${frame.ane_power_watts.toFixed(2)} W`],
          ["Tier", frame.ane_tier.toUpperCase()],
        ],
      };
    case "slc":
      return {
        title: "System Level Cache / UMA Fabric",
        tier: frame.memory.tier,
        metrics: [
          ["SoC Power", `${frame.soc_power_watts.toFixed(2)} W`],
          ["DRAM Power", `${frame.memory.power_watts.toFixed(2)} W`],
          ["Bus Proxy", "Driven by SoC W + Mem Pressure"],
        ],
      };
    case "ssd_ctrl":
    case "nand":
      return {
        title:
          id === "ssd_ctrl"
            ? "NVMe SSD Controller"
            : "NAND Flash Storage Array",
        tier: frame.ssd.tier,
        metrics: [
          ["Read Rate", `${frame.ssd.read_mb_s.toFixed(1)} MB/s`],
          ["Write Rate", `${frame.ssd.write_mb_s.toFixed(1)} MB/s`],
          [
            "Combined",
            `${(frame.ssd.read_mb_s + frame.ssd.write_mb_s).toFixed(1)} MB/s`,
          ],
        ],
      };
    case "memory":
      return {
        title: "Unified Memory (16 GB LPDDR4X)",
        tier: frame.memory.tier,
        metrics: [
          [
            "Used / Total",
            `${frame.memory.used_gb.toFixed(2)} / ${frame.memory.total_gb.toFixed(0)} GB`,
          ],
          ["Pressure", `${frame.memory.pressure_pct.toFixed(1)}%`],
          ["Swap Used", `${frame.memory.swap_used_gb.toFixed(2)} GB`],
          ["RAM Power", `${frame.memory.power_watts.toFixed(2)} W`],
        ],
      };
    case "io_complex":
      return {
        title: "Thunderbolt / USB-C & Wi-Fi / BT",
        tier: frame.network.tier,
        metrics: [
          ["Network RX", `${frame.network.read_mb_s.toFixed(2)} MB/s`],
          ["Network TX", `${frame.network.write_mb_s.toFixed(2)} MB/s`],
          [
            "Combined",
            `${(frame.network.read_mb_s + frame.network.write_mb_s).toFixed(2)} MB/s`,
          ],
        ],
      };
  }
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  frame,
  mode,
  onModeChange,
  utilView,
  onUtilViewChange,
  preset,
  onPresetChange,
  connectionStatus,
  isStale,
  tickCount,
  selectedId,
  onClearSelection,
}) => {
  const peakTemp = [
    frame.p_cluster.temp_c,
    frame.e_cluster.temp_c,
    frame.gpu.temp_c,
  ].reduce<number | null>((acc, v) => {
    if (v === null) return acc;
    return acc === null ? v : Math.max(acc, v);
  }, null);

  const inspector = selectedId ? getInspectorDetails(selectedId, frame) : null;

  return (
    <>
      {/* TOP HUD BAR */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-[#060911]/85 px-5 py-3 backdrop-blur-md">
        <div className="pointer-events-auto flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-xs font-bold text-cyan-300">
            M1
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">
              Apple M1 Hardware Telemetry
            </h1>
            <p className="text-[11px] text-slate-400">
              4P + 4E CPU • 8-Core GPU • 16-Core ANE • 16 GB UMA
            </p>
          </div>
        </div>

        {/* GLOBAL TELEMETRY METRICS (fixed widths prevent layout shift) */}
        <div className="pointer-events-auto flex items-center gap-5 rounded-lg border border-slate-800/90 bg-slate-950/70 px-4 py-1.5">
          <div className="w-[84px]">
            <div className="text-[10px] tracking-wider text-slate-400 uppercase">
              SoC Power
            </div>
            <div className="font-mono-tabular text-sm font-bold text-cyan-300">
              {frame.soc_power_watts.toFixed(2)} W
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="w-[74px]">
            <div className="text-[10px] tracking-wider text-slate-400 uppercase">
              Peak Temp
            </div>
            <div className="font-mono-tabular text-sm font-bold text-slate-100">
              {peakTemp !== null ? `${peakTemp.toFixed(1)} °C` : "N/A"}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="w-[96px]">
            <div className="text-[10px] tracking-wider text-slate-400 uppercase">
              Memory
            </div>
            <div className="font-mono-tabular text-sm font-bold text-slate-100">
              {frame.memory.used_gb.toFixed(1)} / {frame.memory.total_gb.toFixed(0)} GB
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="w-[62px]">
            <div className="text-[10px] tracking-wider text-slate-400 uppercase">
              Ticks
            </div>
            <div className="font-mono-tabular text-sm font-semibold text-slate-300">
              #{tickCount}
            </div>
          </div>
        </div>

        {/* MODE TOGGLE + CONNECTION STATUS */}
        <div className="pointer-events-auto flex items-center gap-2.5">
          {mode === "live" && isStale && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
              Stale (&gt;3s)
            </span>
          )}

          {mode === "live" && (
            <span className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-slate-300">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === "connected" && !isStale
                    ? "bg-emerald-400"
                    : connectionStatus === "connecting" ||
                        connectionStatus === "reconnecting"
                      ? "bg-amber-400"
                      : "bg-red-400"
                }`}
              />
              {connectionStatus === "connected"
                ? "WS Live"
                : connectionStatus === "reconnecting"
                  ? "Reconnecting"
                  : "Connecting"}
            </span>
          )}

          <div
            className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5"
            role="group"
            aria-label="Utilization Metric View"
          >
            <button
              type="button"
              onClick={() => onUtilViewChange("scaled")}
              title="Frequency-scaled utilization (effective compute throughput relative to max clock)"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                utilView === "scaled"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              SCALED
            </button>
            <button
              type="button"
              onClick={() => onUtilViewChange("active")}
              title="Raw active duty cycle (non-idle residency regardless of clock frequency)"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                utilView === "active"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              ACTIVE
            </button>
          </div>

          <div
            className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5"
            role="group"
            aria-label="Telemetry Data Source"
          >
            <button
              type="button"
              onClick={() => onModeChange("live")}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                mode === "live"
                  ? "bg-cyan-500/20 text-cyan-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              LIVE
            </button>
            <button
              type="button"
              onClick={() => onModeChange("simulated")}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                mode === "simulated"
                  ? "bg-cyan-500/20 text-cyan-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              SIMULATED
            </button>
          </div>
        </div>
      </header>

      {/* OPTIONAL INSPECTOR CARD (Bottom-Left above footer) */}
      {inspector && (
        <aside className="fixed bottom-16 left-5 z-20 w-72 rounded-xl border border-slate-800 bg-[#0b1222]/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: TIER_PALETTES[inspector.tier].accent }}
              />
              <h2 className="text-xs font-semibold text-slate-100">
                {inspector.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-xs text-slate-400 hover:text-slate-200"
              aria-label="Close inspector"
            >
              ✕
            </button>
          </div>
          <dl className="space-y-1 text-xs">
            {inspector.metrics.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between">
                <dt className="text-slate-400">{label}</dt>
                <dd className="font-mono-tabular font-medium text-slate-100">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      )}

      {/* BOTTOM HUD BAR: SIMULATOR PRESETS + TIER LEGEND */}
      <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 bg-[#060911]/85 px-5 py-2.5 backdrop-blur-md">
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
            {mode === "simulated" ? "Simulator Preset:" : "Source:"}
          </span>
          {mode === "simulated" ? (
            <div className="flex items-center gap-1.5">
              {SIMULATOR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPresetChange(p.id)}
                  title={p.description}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    preset === p.id
                      ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="font-mono-tabular text-xs text-slate-300">
              macmon (IOReport/SMC) + psutil @ 1 Hz • Click any block to inspect
            </span>
          )}
        </div>

        {/* TIER LEGEND */}
        <div className="pointer-events-auto flex items-center gap-4">
          {TIERS.map(({ id, label }) => (
            <div key={id} className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: TIER_PALETTES[id].accent }}
              />
              <span>{label}</span>
            </div>
          ))}
        </div>
      </footer>
    </>
  );
};
