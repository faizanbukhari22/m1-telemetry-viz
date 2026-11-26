import type {
  EdgeFlow,
  LayoutMode,
  LoadTier,
  TelemetrySnapshot,
  TopologyManifest,
  VisibleEdge,
  VisibleGraph,
} from "../types/telemetryV1";

const TIER_RANK: Record<LoadTier, number> = {
  idle: 0,
  nominal: 1,
  elevated: 2,
  critical: 3,
};

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function computeVisibleGraph(
  manifest: TopologyManifest,
  selectedIds: ReadonlySet<string>
): VisibleGraph {
  const nodes = manifest.nodes.filter((n) => selectedIds.has(n.id));
  const nodeById = new Map(manifest.nodes.map((n) => [n.id, n]));

  if (nodes.length <= 1) {
    return { layoutMode: "hero", nodes, edges: [] };
  }

  const layoutMode: LayoutMode = nodes.length <= 3 ? "bridge" : "board";
  const directEdges: VisibleEdge[] = [];
  const connectedPairs = new Set<string>();

  for (const e of manifest.edges) {
    if (selectedIds.has(e.source) && selectedIds.has(e.target)) {
      directEdges.push({
        id: e.id,
        source: e.source,
        target: e.target,
        kind: "direct",
        label: e.label,
        viaLabels: [],
        underlyingEdgeIds: [e.id],
      });
      connectedPairs.add(pairKey(e.source, e.target));
    }
  }

  // Adjacency over full manifest for BFS bridging through unselected nodes
  const adj = new Map<string, Array<{ next: string; edgeId: string }>>();
  const pushAdj = (from: string, next: string, edgeId: string) => {
    const list = adj.get(from);
    if (list) {
      list.push({ next, edgeId });
    } else {
      adj.set(from, [{ next, edgeId }]);
    }
  };

  for (const e of manifest.edges) {
    pushAdj(e.source, e.target, e.id);
    pushAdj(e.target, e.source, e.id);
  }

  const bridgedEdges: VisibleEdge[] = [];
  const seenBridges = new Set<string>();

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const start = nodes[i].id;
      const goal = nodes[j].id;
      const key = pairKey(start, goal);
      if (connectedPairs.has(key) || seenBridges.has(key)) continue;

      // BFS traversing only unselected intermediate nodes
      const queue: Array<{ cur: string; via: string[]; edgeIds: string[] }> = [
        { cur: start, via: [], edgeIds: [] },
      ];
      const visited = new Set<string>([start]);
      let found: { via: string[]; edgeIds: string[] } | null = null;

      while (queue.length > 0 && !found) {
        const current = queue.shift();
        if (!current) break;
        const { cur, via, edgeIds } = current;
        for (const step of adj.get(cur) ?? []) {
          if (step.next === goal) {
            found = { via, edgeIds: [...edgeIds, step.edgeId] };
            break;
          }
          if (!visited.has(step.next) && !selectedIds.has(step.next)) {
            visited.add(step.next);
            queue.push({
              cur: step.next,
              via: [...via, step.next],
              edgeIds: [...edgeIds, step.edgeId],
            });
          }
        }
      }

      if (found && found.via.length > 0) {
        seenBridges.add(key);
        const viaLabels = found.via.map((id) => nodeById.get(id)?.label ?? id);
        bridgedEdges.push({
          id: `bridge.${start}__${goal}`,
          source: start,
          target: goal,
          kind: "bridged",
          label: `via ${viaLabels.join(" → ")}`,
          viaLabels,
          underlyingEdgeIds: found.edgeIds,
        });
      }
    }
  }

  return {
    layoutMode,
    nodes,
    edges: [...directEdges, ...bridgedEdges],
  };
}

export function resolveEdgeFlow(
  edge: VisibleEdge,
  snapshot: TelemetrySnapshot | null
): EdgeFlow {
  if (!snapshot) {
    return { activity_pct: 0, direction: "bidirectional", tier: "idle" };
  }
  const flows = edge.underlyingEdgeIds
    .map((id) => snapshot.edges[id])
    .filter((f): f is EdgeFlow => Boolean(f));

  if (flows.length === 0) {
    return { activity_pct: 0, direction: "bidirectional", tier: "idle" };
  }
  if (flows.length === 1) {
    return flows[0];
  }
  // Bottleneck: minimum activity across bridged hops
  const minActivity = Math.min(...flows.map((f) => f.activity_pct));
  const bottleneck = flows.reduce((acc, cur) =>
    TIER_RANK[cur.tier] < TIER_RANK[acc.tier] ? cur : acc
  );
  const throughput =
    flows.find((f) => f.throughput_mb_s != null)?.throughput_mb_s ?? null;
  return {
    activity_pct: minActivity,
    throughput_mb_s: throughput,
    direction: "bidirectional",
    tier: bottleneck.tier,
  };
}
