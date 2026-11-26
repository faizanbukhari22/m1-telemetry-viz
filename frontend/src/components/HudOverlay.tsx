import React from "react";
import type { ConnectionStatus, TelemetryMode } from "../hooks/useUniversalTelemetry";
import { SIM_PROFILES } from "../simulator/profiles";
import type {
  LoadTier,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";
import { TIER_PALETTES } from "./ComponentNode";

interface TopHudProps {
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  mode: TelemetryMode;
  onModeChange: (mode: TelemetryMode) => void;
  simProfileId: string;
  onSimProfileChange: (id: string) => void;
  paused: boolean;
  onTogglePaused: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  connectionStatus: ConnectionStatus;
}

interface BottomHudProps {
  manifest: TopologyManifest;
  mode: TelemetryMode;
  selectedCount: number;
}

const TIERS: Array<{ id: LoadTier; label: string }> = [
  { id: "idle", label: "Idle" },
  { id: "nominal", label: "Nominal" },
  { id: "elevated", label: "Elevated" },
  { id: "critical", label: "Critical" },
];

export const TopHud: React.FC<TopHudProps> = ({
  manifest,
  snapshot,
  mode,
  onModeChange,
  simProfileId,
  onSimProfileChange,
  paused,
  onTogglePaused,
  drawerOpen,
  onToggleDrawer,
  connectionStatus,
}) => {
  const peakTemp = Object.values(snapshot.nodes).reduce<number | null>(
    (acc, node) => {
      if (node.temp_c == null) return acc;
      return acc === null ? node.temp_c : Math.max(acc, node.temp_c);
    },
    null
  );

  const statusMeta: Record<
    ConnectionStatus,
    { dot: string; label: string }
  > = {
    connected: { dot: "bg-emerald-400", label: "WS Live" },
    connecting: { dot: "bg-amber-400", label: "Connecting" },
    disconnected: { dot: "bg-rose-400", label: "Offline" },
    simulated: { dot: "bg-cyan-400", label: "SIM" },
  };
  const conn = statusMeta[connectionStatus];

  return (
    <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0d1322]/90 px-4 py-2.5 backdrop-blur-md">
      {/* Brand + Host Info */}
      <div className="flex items-center gap-2.5">
        <div className="font-mono-tabular flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-xs font-bold text-cyan-300">
          SV
        </div>
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-slate-50">
            {manifest.host.cpu_model}
          </h1>
          <p className="text-xs text-slate-400">
            {manifest.host.os} · {manifest.host.arch} · {manifest.nodes.length} components
            {manifest.host.is_unified_memory ? " · Unified Memory" : ""}
          </p>
        </div>
      </div>

      {/* System Power / Thermal / Fan Readout */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-[#111827]/90 px-3.5 py-1.5">
        <div className="w-[74px]">
          <div className="text-xs text-slate-400">System</div>
          <div className="font-mono-tabular text-sm font-bold text-cyan-300">
            {snapshot.sys_power_watts != null
              ? `${snapshot.sys_power_watts.toFixed(1)} W`
              : "N/A"}
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[72px]">
          <div className="text-xs text-slate-400">Peak Temp</div>
          <div className="font-mono-tabular text-sm font-bold text-slate-100">
            {peakTemp !== null ? `${peakTemp.toFixed(1)} °C` : "N/A"}
          </div>
        </div>
        <div className="h-6 w-px bg-slate-800" />
        <div className="w-[76px]">
          <div className="text-xs text-slate-400">Fan</div>
          <div className="font-mono-tabular text-sm font-semibold text-slate-200">
            {snapshot.fan_rpm != null ? `${snapshot.fan_rpm} rpm` : "N/A"}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {snapshot.thermal_throttle && (
          <span className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300">
            ◆ THROTTLE
          </span>
        )}

        <span
          className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-200"
          aria-live="polite"
        >
          <span className={`h-2 w-2 rounded-full ${conn.dot}`} />
          {conn.label}
        </span>

        <button
          type="button"
          onClick={onTogglePaused}
          title="Pause / Resume live updates (Space)"
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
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
          aria-label="Telemetry Data Source"
        >
          <button
            type="button"
            onClick={() => onModeChange("live")}
            aria-pressed={mode === "live"}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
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
            aria-pressed={mode === "simulated"}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
              mode === "simulated"
                ? "bg-cyan-500/20 text-cyan-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            SIM
          </button>
        </div>

        {mode === "simulated" && (
          <select
            value={simProfileId}
            onChange={(e) => onSimProfileChange(e.target.value)}
            aria-label="Simulated hardware profile"
            className="cursor-pointer rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs font-medium text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            {SIM_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={drawerOpen}
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
            drawerOpen
              ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-200"
              : "border-slate-700 bg-[#161f30] text-slate-200 hover:border-slate-500"
          }`}
        >
          {drawerOpen ? "Hide Panel" : "Panel"}
        </button>
      </div>
    </header>
  );
};

export const BottomHud: React.FC<BottomHudProps> = ({
  manifest,
  mode,
  selectedCount,
}) => (
  <footer className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 bg-[#0d1322]/90 px-4 py-2 backdrop-blur-md">
    <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-xs text-slate-300">
      <span>
        Host: <strong className="text-slate-100">{manifest.host.hostname}</strong>
      </span>
      <span className="text-slate-500">·</span>
      <span>
        Showing {selectedCount}/{manifest.nodes.length} components
      </span>
      <span className="text-slate-500">·</span>
      <span className="text-slate-400">
        {mode === "simulated" ? "Simulated 1 Hz" : "Live WS /ws/v1/telemetry"} · Keys: Space (Pause), Esc (Close Panel)
      </span>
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
