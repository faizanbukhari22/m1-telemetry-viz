import type {
  HardwareNode,
  LayoutResult,
  PositionedNode,
  VisibleGraph,
} from "../types/telemetryV1";

function tierIndex(node: HardwareNode): 0 | 1 | 2 {
  if (node.kind === "cpu" || node.kind === "gpu" || node.kind === "npu") {
    return 0;
  }
  if (node.kind === "memory") {
    return 1;
  }
  return 2;
}

export function computeIsometricLayout(
  graph: VisibleGraph,
  width = 1000,
  height = 620
): LayoutResult {
  const { layoutMode, nodes, edges } = graph;
  const positioned: PositionedNode[] = [];

  if (layoutMode === "hero") {
    if (nodes.length === 1) {
      positioned.push({
        node: nodes[0],
        x: width / 2,
        y: height / 2 - 20,
        scale: 1.35,
      });
    }
    return { layoutMode, width, height, nodes: positioned, edges };
  }

  if (layoutMode === "bridge") {
    const count = nodes.length;
    const span = Math.min(width * 0.64, 560);
    const startX = width / 2 - span / 2;
    nodes.forEach((node, i) => {
      const x =
        count <= 1
          ? width / 2
          : count === 2
            ? startX + i * span
            : startX + (i * span) / (count - 1);
      const y = count === 3 && i === 1 ? height * 0.36 : height * 0.56;
      positioned.push({
        node,
        x: Math.round(x),
        y: Math.round(y),
        scale: 1.05,
      });
    });
    return { layoutMode, width, height, nodes: positioned, edges };
  }

  // 3-tier hierarchical isometric board
  const tiers: [HardwareNode[], HardwareNode[], HardwareNode[]] = [[], [], []];
  for (const n of nodes) {
    tiers[tierIndex(n)].push(n);
  }
  const activeTiers = tiers
    .map((items, idx) => ({ idx, items }))
    .filter((t) => t.items.length > 0);

  const yBand =
    activeTiers.length === 1
      ? [height * 0.5]
      : activeTiers.length === 2
        ? [height * 0.32, height * 0.68]
        : [height * 0.22, height * 0.52, height * 0.8];

  activeTiers.forEach((tier, rowIdx) => {
    const count = tier.items.length;
    const padX = Math.max(120, width * 0.14);
    const usableW = width - padX * 2;
    tier.items.forEach((node, colIdx) => {
      const x =
        count === 1 ? width / 2 : padX + (colIdx * usableW) / (count - 1);
      const isoJitter = count > 2 && colIdx % 2 === 1 ? 14 : 0;
      positioned.push({
        node,
        x: Math.round(x),
        y: Math.round(yBand[rowIdx] + isoJitter),
        scale: count >= 5 ? 0.86 : 0.96,
      });
    });
  });

  return { layoutMode, width, height, nodes: positioned, edges };
}
