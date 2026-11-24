import React from "react";
import { SIMULATOR_PRESETS } from "../simulator/presets";
import type {
  ConnectionStatus,
  LoadTier,
  SimulatorPresetId,
  TelemetryFrame,
  TelemetryMode,
  UtilViewMode,
} from "../types/telemetry";
import { TIER_PALETTES } from "./ComponentNode";

interface TopHudProps {
  frame: TelemetryFrame;
  mode: TelemetryMode;
  onModeChange: (mode: TelemetryMode) => void;
  utilView: UtilViewMode;
  onUtilViewChange: (view: UtilViewMode) => void;
  paused: boolean;
  onTogglePaused: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  connectionStatus: ConnectionStatus;
  isStale: boolean;
}

interface BottomHudProps {
  mode: TelemetryMode;
  preset: SimulatorPresetId;
  onPresetChange: (preset: SimulatorPresetId) => void;
  tickCount: number;
}

const TIERS: Array<{ id: LoadTier; label: string }> = [
  { id: "idle", label: "Idle" },
  { id: "nominal", label: "Nominal" },
  { id: "elevated", label: "Elevated" },
  { id: "critical", label: "Critical" },
];

export const TopHud: React.FC<TopHudProps> = ({
  frame,
  mode,
  onModeChange,
  utilView,
  onUtilViewChange,
  paused,
  onTogglePaused,
  drawerOpen,
  onToggleDrawer,
  connectionStatus,
  isStale,
}) => {
  const peakTemp = [
    frame.p_cluster.temp_c,
    frame.e_cluster.temp_c,
    frame.gpu.temp_c,
  ].reduce<number | null>((acc, v) => {
    if (v === null) return acc;
    return acc === null ? v : Math.max(acc, v);
  }, null);

  const gpuVram = frame.memory.gpu_in_use_gb ?? 0;

  return (
    <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0d1322]/90 px-4 py-2.5 backdrop-blur-md">
      {/* Brand */}
      <div className="flex items-center gap-2.5">
        <div className="font-mono-tabular flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-xs font-bold text-cyan-300">
          M1
        </div>
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-slate-50">
            Apple M1 Telemetry Console
          </h1>
          <p className="text-xs text-slate-400">
            4P+4E CPU • 8-Core GPU • 16-Core ANE • 16 GB UMA
          </p>
        </div>
      </div>

      {/* Global Metrics (fixed widths prevent CLS) */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-[#111827]/90 px-3.5 py-1.5">
        <div className="w-[68px]">
          <div className="text-xs text-slate-400">SoC</div>
          <div className="font-mono-tabular text-sm font-bold text-cyan-300">
            {frame.soc_power_watts.toFixed(1)} W
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[68px]">
          <div className="text-xs text-slate-400">System</div>
          <div className="font-mono-tabular text-sm font-semibold text-slate-100">
            {frame.sys_power_watts != null
              ? `${frame.sys_power_watts.toFixed(1)} W`
              : "N/A"}
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[68px]">
          <div className="text-xs text-slate-400">Temp</div>
          <div className="font-mono-tabular text-sm font-bold text-slate-100">
            {peakTemp !== null ? `${peakTemp.toFixed(1)} °C` : "N/A"}
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[74px]">
          <div className="text-xs text-slate-400">Fan</div>
          <div className="font-mono-tabular text-sm font-semibold text-slate-200">
            {frame.fan_rpm != null ? `${frame.fan_rpm} rpm` : "N/A"}
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[96px]">
          <div className="text-xs text-slate-400">UMA / VRAM</div>
          <div className="font-mono-tabular text-sm font-semibold text-slate-100">
            {frame.memory.used_gb.toFixed(1)} / {gpuVram.toFixed(1)}G
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {frame.thermal_throttle && (
          <span className="rounded-lg border border-red-500/50 bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-300">
            ◆ THROTTLE
          </span>
        )}

        {mode === "live" && isStale && !paused && (
          <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
            ▲ STALE
          </span>
        )}

        {mode === "live" && (
          <span className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-300">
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
              ? "WS"
              : connectionStatus === "reconnecting"
                ? "Retry"
                : "Init"}
          </span>
        )}

        <button
          type="button"
          onClick={onTogglePaused}
          title="Pause / Resume live updates (Space)"
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            paused
              ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
              : "border-slate-700 bg-[#161f30] text-slate-200 hover:border-cyan-400/50"
          }`}
        >
          {paused ? "▶ RESUME" : "⏸ PAUSE"}
        </button>

        <div
          className="inline-flex rounded-lg border border-slate-700 bg-[#111827] p-0.5"
          role="group"
          aria-label="Utilization Metric View"
        >
          <button
            type="button"
            onClick={() => onUtilViewChange("scaled")}
            title="Frequency-scaled utilization (S)"
            className={`cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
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
            title="Raw active duty cycle (S)"
            className={`cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
              utilView === "active"
                ? "bg-emerald-500/20 text-emerald-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            ACTIVE
          </button>
        </div>

        <div
          className="inline-flex rounded-lg border border-slate-700 bg-[#111827] p-0.5"
          role="group"
          aria-label="Telemetry Data Source"
        >
          <button
            type="button"
            onClick={() => onModeChange("live")}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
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
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              mode === "simulated"
                ? "bg-cyan-500/20 text-cyan-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            SIM
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleDrawer}
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            drawerOpen
              ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-200"
              : "border-slate-700 bg-[#161f30] text-slate-300 hover:border-slate-500"
          }`}
        >
          {drawerOpen ? "Hide Panel" : "Panel"}
        </button>
      </div>
    </header>
  );
};

export const BottomHud: React.FC<BottomHudProps> = ({
  mode,
  preset,
  onPresetChange,
  tickCount,
}) => (
  <footer className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 bg-[#0d1322]/90 px-4 py-2 backdrop-blur-md">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-slate-400">
        {mode === "simulated" ? "Preset (1–4):" : "Source:"}
      </span>
      {mode === "simulated" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {SIMULATOR_PRESETS.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onPresetChange(p.id)}
              title={p.description}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                preset === p.id
                  ? "border-cyan-400/60 bg-cyan-500/20 font-semibold text-cyan-200"
                  : "border-slate-700 bg-[#161f30] font-medium text-slate-300 hover:border-slate-500"
              }`}
            >
              {idx + 1}. {p.label}
            </button>
          ))}
        </div>
      ) : (
        <span className="font-mono-tabular text-xs text-slate-300">
          macmon (IOReport/SMC) + psutil @ 1 Hz • Tick #{tickCount} • Keys: Space (Pause), S (Scaled/Active)
        </span>
      )}
    </div>

    {/* Non-color + Color Tier Legend */}
    <div className="flex items-center gap-4 text-xs text-slate-300">
      {TIERS.map(({ id, label }) => {
        const p = TIER_PALETTES[id];
        return (
          <span key={id} className="flex items-center gap-1">
            <span style={{ color: p.accentSoft }}>{p.symbol}</span>
            <span>{label}</span>
          </span>
        );
      })}
    </div>
  </footer>
);
