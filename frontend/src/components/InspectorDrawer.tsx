import React from "react";
import { type AnomalyEvent, formatAnomalyTimestamp } from "../hooks/useUniversalTelemetry";
import type {
  HardwareNode,
  LoadTier,
  NodeMetrics,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";
import { TIER_PALETTES } from "./ComponentNode";

export type DrawerTab = "inspector" | "anomalies" | "processes" | "training";

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  inspectedId: string;
  historyByNode: Record<string, number[]>;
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

function buildNodeRows(node: HardwareNode, metrics: NodeMetrics | undefined): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["Kind / Vendor", `${node.kind.toUpperCase()} · ${node.vendor.toUpperCase()}`],
  ];

  if (node.specs.cores != null) {
    rows.push(["Cores", String(node.specs.cores)]);
  }
  if (node.specs.peak_mhz != null) {
    rows.push(["Peak Clock", `${node.specs.peak_mhz} MHz`]);
  }
  if (node.capabilities.includes("utilization")) {
    rows.push([
      "Utilization",
      metrics?.utilization_pct != null ? `${metrics.utilization_pct.toFixed(1)}%` : "N/A",
    ]);
  }
  if (node.capabilities.includes("active_utilization")) {
    rows.push([
      "Active Duty",
      metrics?.active_utilization_pct != null
        ? `${metrics.active_utilization_pct.toFixed(1)}%`
        : "N/A",
    ]);
  }
  if (node.capabilities.includes("memory")) {
    rows.push([
      "Memory Used / Total",
      metrics?.used_gb != null && metrics?.total_gb != null
        ? `${metrics.used_gb.toFixed(2)} / ${metrics.total_gb.toFixed(0)} GB`
        : "N/A",
    ]);
    if (metrics?.swap_used_gb != null) {
      rows.push(["Swap Used", `${metrics.swap_used_gb.toFixed(2)} GB`]);
    }
  }
  if (node.capabilities.includes("freq")) {
    rows.push([
      "Frequency",
      metrics?.freq_mhz != null ? `${metrics.freq_mhz} MHz` : "N/A",
    ]);
  }
  if (node.capabilities.includes("power")) {
    rows.push([
      "Power Draw",
      metrics?.power_watts != null ? `${metrics.power_watts.toFixed(2)} W` : "N/A",
    ]);
  }
  if (node.capabilities.includes("temp")) {
    rows.push([
      "Temperature",
      metrics?.temp_c != null ? `${metrics.temp_c.toFixed(1)} °C` : "N/A",
    ]);
  }
  if (node.capabilities.includes("io")) {
    const read = metrics?.read_mb_s ?? 0;
    const write = metrics?.write_mb_s ?? 0;
    rows.push(["Read / RX", `${read.toFixed(1)} MB/s`]);
    rows.push(["Write / TX", `${write.toFixed(1)} MB/s`]);
    rows.push(["Combined I/O", `${(read + write).toFixed(1)} MB/s`]);
  }

  return rows;
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  open,
  onClose,
  tab,
  onTabChange,
  manifest,
  snapshot,
  inspectedId,
  historyByNode,
  anomalies,
  onClearAnomalies,
}) => {
  if (!open) return null;

  const node =
    manifest.nodes.find((n) => n.id === inspectedId) ?? manifest.nodes[0];
  const metrics = node ? snapshot.nodes[node.id] : undefined;
  const tier: LoadTier = metrics?.tier ?? "idle";
  const palette = TIER_PALETTES[tier];
  const isIoOnly =
    node != null &&
    node.capabilities.includes("io") &&
    !node.capabilities.includes("utilization");
  const series = node ? (historyByNode[node.id] ?? []) : [];
  const rows = node ? buildNodeRows(node, metrics) : [];
  const procs = snapshot.top_processes ?? [];
  const train = snapshot.training_step;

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
              className={`cursor-pointer rounded-lg py-1.5 text-xs transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                tab === id
                  ? "bg-cyan-500/20 font-semibold text-cyan-200"
                  : "font-medium text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
              {id === "anomalies" && anomalies.length > 0 && (
                <span className="ml-1 rounded bg-rose-500/25 px-1 text-rose-300">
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
          className="cursor-pointer rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          ✕
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "inspector" && node && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-50">{node.label}</h2>
                <p className="text-xs text-slate-400">
                  Click any silicon block to inspect capabilities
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
              values={series}
              color={palette.accentSoft}
              unit={isIoOnly ? " MB/s" : "%"}
              minMax={isIoOnly ? 500 : 100}
            />

            <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-[#111827]">
              {rows.map(([label, value]) => (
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
                  className="cursor-pointer rounded px-1.5 py-0.5 text-xs text-slate-300 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                >
                  Clear
                </button>
              )}
            </div>
            {anomalies.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs text-slate-400">
                No critical threshold violations detected yet. Saturation and thermal
                events appear here.
              </div>
            ) : (
              <div className="space-y-2">
                {anomalies.map((item) => {
                  const p = TIER_PALETTES.critical;
                  return (
                    <div
                      key={item.id}
                      className="space-y-1 rounded-xl border p-3 text-xs"
                      style={{
                        borderColor: `${p.accent}55`,
                        backgroundColor: `${p.accent}14`,
                      }}
                    >
                      <div className="font-mono-tabular flex items-center justify-between gap-2">
                        <span style={{ color: p.accentSoft }} className="truncate font-bold">
                          {p.symbol} {item.nodeId}
                        </span>
                        <span className="shrink-0 text-slate-400">
                          {formatAnomalyTimestamp(item.timestamp)}
                        </span>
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
                Sampled via psutil (&lt;0.3% CPU overhead)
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
                POST real DataLoader → Compute → Sync timings from MLX or PyTorch.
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
                  <span className="text-slate-400">DataLoad</span>
                  <span className="font-mono-tabular font-semibold text-slate-100">
                    {train.data_load_ms} ms
                  </span>
                </div>
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">Fwd / Bwd</span>
                  <span className="font-mono-tabular font-semibold text-amber-300">
                    {train.forward_backward_ms} ms
                  </span>
                </div>
                <div className="flex justify-between px-3.5 py-2 text-xs">
                  <span className="text-slate-400">Optimizer Sync</span>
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
