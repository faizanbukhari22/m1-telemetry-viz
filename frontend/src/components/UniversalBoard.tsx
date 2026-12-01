import { useMemo } from "react";
import { computeVisibleGraph, resolveEdgeFlow } from "../layout/graphFilter";
import { computeIsometricLayout } from "../layout/isometricLayout";
import type {
  LoadTier,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";

const TIER_STROKE: Record<LoadTier, string> = {
  idle: "#475569",
  nominal: "#34d399",
  elevated: "#fbbf24",
  critical: "#fb7185",
};

const TIER_SYMBOL: Record<LoadTier, string> = {
  idle: "●",
  nominal: "◎",
  elevated: "▲",
  critical: "◆",
};

interface Props {
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  selectedIds: ReadonlySet<string>;
  inspectedId: string;
  historyByNode: Record<string, number[]>;
  onInspect: (id: string) => void;
}

export function UniversalBoard({
  manifest,
  snapshot,
  selectedIds,
  inspectedId,
  historyByNode,
  onInspect,
}: Props) {
  const layout = useMemo(() => {
    const graph = computeVisibleGraph(manifest, selectedIds);
    return computeIsometricLayout(graph, 1000, 620);
  }, [manifest, selectedIds]);

  const posById = useMemo(
    () => new Map(layout.nodes.map((p) => [p.node.id, p])),
    [layout.nodes]
  );

  const train = snapshot.training_step;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#090d16]">
      {train && (
        <div className="mx-auto mt-2 flex w-full max-w-[960px] flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/35 bg-[#111827]/90 px-4 py-1.5 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="text-xs font-semibold text-slate-100">
              Training Hook Active:
            </span>
            <span className="font-mono-tabular text-xs text-cyan-300">
              {train.run_name} • step {train.step}
            </span>
          </div>
          <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md border border-slate-700 bg-[#161f30] px-2 py-0.5 text-slate-200">
              DataLoad <strong className="text-cyan-300">{train.data_load_ms}ms</strong>
            </span>
            <span className="text-slate-400">→</span>
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">
              GPU Fwd/Bwd <strong className="text-amber-300">{train.forward_backward_ms}ms</strong>
            </span>
            <span className="text-slate-400">→</span>
            <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
              Sync <strong className="text-emerald-300">{train.optimizer_sync_ms}ms</strong>
            </span>
            {train.tokens_per_sec != null && (
              <span className="rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 font-bold text-cyan-200">
                {train.tokens_per_sec} tok/s
              </span>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-full w-full select-none"
          role="region"
          aria-label="Universal Hardware Telemetry Board"
        >
          <defs>
            <linearGradient id="siliconTop" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>

          {/* Communication Edges (Direct + Bridged Indirect) */}
          {layout.edges.map((edge) => {
            const src = posById.get(edge.source);
            const dst = posById.get(edge.target);
            if (!src || !dst) return null;
            const flow = resolveEdgeFlow(edge, snapshot);
            const stroke = TIER_STROKE[flow.tier];
            const midX = (src.x + dst.x) / 2;
            const midY = (src.y + dst.y) / 2;

            return (
              <g key={edge.id}>
                <line
                  x1={src.x}
                  y1={src.y}
                  x2={dst.x}
                  y2={dst.y}
                  stroke={stroke}
                  strokeWidth={edge.kind === "bridged" ? 2.5 : 3.5}
                  strokeDasharray={edge.kind === "bridged" ? "8 6" : "10 6"}
                  opacity={flow.tier === "idle" ? 0.35 : 0.9}
                  className={flow.tier === "idle" ? "" : "telemetry-flow-line"}
                />
                <rect
                  x={midX - 64}
                  y={midY - 11}
                  width={128}
                  height={22}
                  rx={6}
                  fill="#0b1120"
                  stroke={stroke}
                  strokeWidth={1}
                  opacity={0.92}
                />
                <text
                  x={midX}
                  y={midY + 4}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize={10}
                  fontFamily="ui-monospace, monospace"
                >
                  {flow.throughput_mb_s != null
                    ? `${flow.throughput_mb_s} MB/s`
                    : edge.label.slice(0, 20)}
                </text>
              </g>
            );
          })}

          {/* 3D Obsidian Silicon Component Blocks */}
          {layout.nodes.map(({ node, x, y, scale }) => {
            const m = snapshot.nodes[node.id];
            const tier = m?.tier ?? "idle";
            const accent = TIER_STROKE[tier];
            const isInspected = inspectedId === node.id;
            const w = 164 * scale;
            const h = 92 * scale;
            const depth = 14 * scale;

            const ioTotal =
              m?.read_mb_s != null
                ? Math.round((m.read_mb_s + (m.write_mb_s ?? 0)) * 10) / 10
                : null;

            const primaryVal =
              m?.utilization_pct != null
                ? `${m.utilization_pct}%`
                : ioTotal != null
                  ? `${ioTotal} MB/s`
                  : "—";

            const gaugePct =
              m?.utilization_pct != null
                ? Math.max(0, Math.min(100, m.utilization_pct))
                : ioTotal != null
                  ? Math.max(0, Math.min(100, (ioTotal / (node.kind === "network" ? 100 : 500)) * 100))
                  : null;

            const subParts: string[] = [];
            if (node.capabilities.includes("memory") && m?.used_gb != null && m?.total_gb != null) {
              subParts.push(`${m.used_gb}/${m.total_gb} GB`);
            }
            if (node.capabilities.includes("freq") && m?.freq_mhz != null) {
              subParts.push(`${m.freq_mhz} MHz`);
            }
            if (node.capabilities.includes("power") && m?.power_watts != null) {
              subParts.push(`${m.power_watts} W`);
            }
            if (node.capabilities.includes("temp") && m?.temp_c != null) {
              subParts.push(`${m.temp_c}°C`);
            }

            const hist = historyByNode[node.id] ?? [];
            const isIoOnly =
              node.capabilities.includes("io") &&
              !node.capabilities.includes("utilization");
            const histMax = Math.max(isIoOnly ? 500 : 100, ...hist, 1);

            return (
              <g
                key={node.id}
                transform={`translate(${x - w / 2}, ${y - h / 2})`}
                onClick={() => onInspect(node.id)}
                className="universal-node"
                tabIndex={0}
                role="button"
                aria-label={`${node.label}: ${primaryVal}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onInspect(node.id);
                  }
                }}
              >
                {/* 3D Bevel Extrusion */}
                <rect
                  x={0}
                  y={depth}
                  width={w}
                  height={h}
                  rx={12}
                  fill="#020617"
                  stroke="#1e293b"
                  strokeWidth={1.5}
                />
                {/* Top Silicon Die */}
                <rect
                  x={0}
                  y={0}
                  width={w}
                  height={h}
                  rx={12}
                  fill="url(#siliconTop)"
                  stroke={isInspected ? "#38bdf8" : accent}
                  strokeWidth={isInspected ? 2.5 : 1.5}
                  className="universal-node-die"
                />
                <text
                  x={12}
                  y={22}
                  fill="#cbd5e1"
                  fontSize={11 * Math.min(1.15, scale)}
                  fontWeight={600}
                >
                  {TIER_SYMBOL[tier]} {node.label.slice(0, 22)}
                </text>
                <text
                  x={12}
                  y={52}
                  fill="#f8fafc"
                  fontSize={22 * Math.min(1.2, scale)}
                  fontWeight={700}
                  fontFamily="ui-monospace, monospace"
                >
                  {primaryVal}
                </text>
                <text
                  x={12}
                  y={h - 14}
                  fill="#94a3b8"
                  fontSize={10}
                  fontFamily="ui-monospace, monospace"
                >
                  {subParts.slice(0, 3).join(" · ")}
                </text>

                {/* Capability-Aware Load Gauge */}
                {gaugePct != null && (
                  <g>
                    <rect
                      x={12}
                      y={h - 7}
                      width={Math.max(0, w - 24)}
                      height={3}
                      rx={1.5}
                      fill="#1e293b"
                    />
                    <rect
                      x={12}
                      y={h - 7}
                      width={Math.max(2, ((w - 24) * gaugePct) / 100)}
                      height={3}
                      rx={1.5}
                      fill={accent}
                    />
                  </g>
                )}

                {/* Hero Mode Inline 60s Sparkline */}
                {layout.layoutMode === "hero" && hist.length > 1 && (
                  <g transform={`translate(0, ${h + depth + 24})`}>
                    <rect
                      x={0}
                      y={0}
                      width={w}
                      height={56}
                      rx={8}
                      fill="#0f172a"
                      stroke="#1e293b"
                    />
                    <polyline
                      fill="none"
                      stroke={accent}
                      strokeWidth={2}
                      points={hist
                        .map((v, i) => {
                          const px = 8 + (i / Math.max(1, hist.length - 1)) * (w - 16);
                          const py = 48 - (Math.max(0, v) / histMax) * 40;
                          return `${px},${py}`;
                        })
                        .join(" ")}
                    />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
