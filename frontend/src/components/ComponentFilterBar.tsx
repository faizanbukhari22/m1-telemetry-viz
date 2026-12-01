import type { LoadTier, TelemetrySnapshot, TopologyManifest } from "../types/telemetryV1";

const TIER_SYMBOL: Record<LoadTier, string> = {
  idle: "●",
  nominal: "◎",
  elevated: "▲",
  critical: "◆",
};

const TIER_COLOR: Record<LoadTier, string> = {
  idle: "text-slate-400",
  nominal: "text-emerald-400",
  elevated: "text-amber-400",
  critical: "text-rose-400",
};

interface Props {
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  selectedIds: ReadonlySet<string>;
  onToggleNode: (id: string) => void;
  onSelectAll: () => void;
  onSoloNode: (id: string) => void;
  onApplyPreset: (ids: string[]) => void;
}

export function ComponentFilterBar({
  manifest,
  snapshot,
  selectedIds,
  onToggleNode,
  onSelectAll,
  onSoloNode,
  onApplyPreset,
}: Props) {
  const allSelected = selectedIds.size === manifest.nodes.length;

  const computeMemIds = manifest.nodes
    .filter((n) => n.kind === "cpu" || n.kind === "gpu" || n.kind === "memory")
    .map((n) => n.id);
  const gpuIds = manifest.nodes
    .filter((n) => n.kind === "gpu" || n.id.includes("vram") || n.id === "mem.uma" || n.kind === "cpu")
    .map((n) => n.id);
  const ioIds = manifest.nodes
    .filter((n) => n.kind === "memory" || n.kind === "storage" || n.kind === "network")
    .map((n) => n.id);
  const hasGpu = manifest.nodes.some((n) => n.kind === "gpu");

  return (
    <nav
      aria-label="Hardware component filter"
      className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 bg-[#0d1322]/90 px-4 py-2 text-xs"
    >
      <span className="font-semibold uppercase tracking-wider text-slate-400">
        Components
      </span>

      <button
        type="button"
        onClick={onSelectAll}
        aria-pressed={allSelected}
        className={`cursor-pointer rounded px-2 py-1 font-medium focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
          allSelected
            ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50"
            : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
        }`}
      >
        All ({manifest.nodes.length})
      </button>

      {computeMemIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(computeMemIds)}
          className="cursor-pointer rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          Compute ↔ Memory
        </button>
      )}

      {hasGpu && gpuIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(gpuIds)}
          className="cursor-pointer rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          GPU Pipeline
        </button>
      )}

      {ioIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(ioIds)}
          className="cursor-pointer rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          I/O & Storage
        </button>
      )}

      <div className="mx-1 h-4 w-px bg-slate-700" />

      {manifest.nodes.map((node) => {
        const active = selectedIds.has(node.id);
        const tier = snapshot.nodes[node.id]?.tier ?? "idle";
        return (
          <div key={node.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => onToggleNode(node.id)}
              onDoubleClick={() => onSoloNode(node.id)}
              title="Click to toggle · Double-click to solo"
              aria-pressed={active}
              className={`cursor-pointer rounded-l px-2 py-1 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                active
                  ? "bg-slate-800 text-slate-100 ring-1 ring-slate-600"
                  : "bg-slate-900/60 text-slate-400 hover:text-slate-200"
              }`}
            >
              <span className={`mr-1 ${TIER_COLOR[tier]}`}>{TIER_SYMBOL[tier]}</span>
              {node.label}
            </button>
            <button
              type="button"
              onClick={() => onSoloNode(node.id)}
              title={`Focus only ${node.label}`}
              aria-label={`Focus only ${node.label}`}
              className="cursor-pointer rounded-r border-l border-slate-700 bg-slate-800/70 px-1.5 py-1 text-[10px] text-slate-300 hover:bg-cyan-500/20 hover:text-cyan-200 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              1×
            </button>
          </div>
        );
      })}
    </nav>
  );
}
