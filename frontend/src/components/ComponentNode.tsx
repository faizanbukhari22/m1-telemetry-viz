import React from "react";
import type { LoadTier, SubsystemId } from "../types/telemetry";

export const ISO_ORIGIN_X = 695;
export const ISO_ORIGIN_Y = 115;

export function isoProject(u: number, v: number, z = 0): [number, number] {
  return [ISO_ORIGIN_X + (u - v), ISO_ORIGIN_Y + (u + v) * 0.5 - z];
}

export function isoPoly(points: Array<[number, number, number]>): string {
  return points
    .map(([u, v, z]) => {
      const [x, y] = isoProject(u, v, z);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export interface TierPalette {
  accent: string;
  accentSoft: string;
  topGradientId: string;
  leftFill: string;
  rightFill: string;
  glowOpacity: number;
  symbol: string;
  shortLabel: string;
}

export const TIER_PALETTES: Record<LoadTier, TierPalette> = {
  idle: {
    accent: "#3b82f6",
    accentSoft: "#60a5fa",
    topGradientId: "url(#grad-idle)",
    leftFill: "#0a1426",
    rightFill: "#101e3a",
    glowOpacity: 0.14,
    symbol: "●",
    shortLabel: "IDLE",
  },
  nominal: {
    accent: "#10b981",
    accentSoft: "#22d3ee",
    topGradientId: "url(#grad-nominal)",
    leftFill: "#081c22",
    rightFill: "#0d2932",
    glowOpacity: 0.24,
    symbol: "◎",
    shortLabel: "NOM",
  },
  elevated: {
    accent: "#f59e0b",
    accentSoft: "#fbbf24",
    topGradientId: "url(#grad-elevated)",
    leftFill: "#211508",
    rightFill: "#30200c",
    glowOpacity: 0.34,
    symbol: "▲",
    shortLabel: "ELEV",
  },
  critical: {
    accent: "#ef4444",
    accentSoft: "#f87171",
    topGradientId: "url(#grad-critical)",
    leftFill: "#240a0f",
    rightFill: "#360f17",
    glowOpacity: 0.46,
    symbol: "◆",
    shortLabel: "CRIT",
  },
};

export interface ComponentNodeProps {
  id: SubsystemId;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  zBase: number;
  height: number;
  title: string;
  subtitle: string;
  primaryMetric: string;
  secondaryMetric?: string;
  tier: LoadTier;
  etchedGrid?: [number, number];
  gaugePct?: number;
  selected: boolean;
  onSelect: (id: SubsystemId) => void;
}

export const ComponentNode: React.FC<ComponentNodeProps> = React.memo(
  ({
    id,
    u0,
    v0,
    u1,
    v1,
    zBase,
    height,
    title,
    subtitle,
    primaryMetric,
    secondaryMetric,
    tier,
    etchedGrid,
    gaugePct,
    selected,
    onSelect,
  }) => {
    const palette = TIER_PALETTES[tier];
    const zTop = zBase + height;
    const pad = 8;

    // Cast PCB shadow
    const shadowPoints = isoPoly([
      [u0 + 6, v0 + 6, zBase],
      [u1 + 10, v0 + 6, zBase],
      [u1 + 10, v1 + 10, zBase],
      [u0 + 6, v1 + 10, zBase],
    ]);

    // Pre-rendered static halo (transitions opacity only — zero GPU blur)
    const haloPoints = isoPoly([
      [u0 - pad, v0 - pad, zBase],
      [u1 + pad, v0 - pad, zBase],
      [u1 + pad, v1 + pad, zBase],
      [u0 - pad, v1 + pad, zBase],
    ]);

    // Top face
    const topPoints = isoPoly([
      [u0, v0, zTop],
      [u1, v0, zTop],
      [u1, v1, zTop],
      [u0, v1, zTop],
    ]);

    // Left-front face (v = v1)
    const leftPoints = isoPoly([
      [u0, v1, zTop],
      [u1, v1, zTop],
      [u1, v1, zBase],
      [u0, v1, zBase],
    ]);

    // Right-front face (u = u1)
    const rightPoints = isoPoly([
      [u1, v0, zTop],
      [u1, v1, zTop],
      [u1, v1, zBase],
      [u1, v0, zBase],
    ]);

    // Optional front-bevel 3D gauge bar (e.g., GPU VRAM or UMA fill)
    let gaugePoints: string | null = null;
    if (typeof gaugePct === "number") {
      const clamped = Math.max(0.04, Math.min(1, gaugePct / 100));
      const fillU = u0 + (u1 - u0) * clamped;
      gaugePoints = isoPoly([
        [u0 + 4, v1, zBase + 7],
        [Math.max(u0 + 8, fillU - 4), v1, zBase + 7],
        [Math.max(u0 + 8, fillU - 4), v1, zBase + 2],
        [u0 + 4, v1, zBase + 2],
      ]);
    }

    // Subtle etched die tiles on top face
    const etchedTiles: string[] = [];
    if (etchedGrid) {
      const [cols, rows] = etchedGrid;
      const du = (u1 - u0 - 20) / cols;
      const dv = (v1 - v0 - 20) / rows;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const eu0 = u0 + 10 + c * du + 2;
          const ev0 = v0 + 10 + r * dv + 2;
          etchedTiles.push(
            isoPoly([
              [eu0, ev0, zTop],
              [eu0 + du - 4, ev0, zTop],
              [eu0 + du - 4, ev0 + dv - 4, zTop],
              [eu0, ev0 + dv - 4, zTop],
            ]),
          );
        }
      }
    }

    const [cx, cy] = isoProject((u0 + u1) / 2, (v0 + v1) / 2, zTop);

    return (
      <g
        className="iso-node select-none"
        onClick={() => onSelect(id)}
        role="button"
        tabIndex={0}
        aria-label={`${title} (${palette.shortLabel}): ${primaryMetric}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(id);
          }
        }}
      >
        {/* Cast PCB drop shadow */}
        <polygon points={shadowPoints} fill="#02040a" opacity={0.65} />

        {/* Pre-rendered flat halo — transitions opacity only */}
        <polygon
          points={haloPoints}
          fill={palette.accent}
          className="tier-glow-layer"
          style={{
            opacity: selected
              ? Math.min(0.58, palette.glowOpacity + 0.16)
              : palette.glowOpacity,
          }}
        />

        {/* Extruded metallic left & right faces */}
        <polygon
          points={leftPoints}
          fill={palette.leftFill}
          stroke={palette.accent}
          strokeOpacity={0.38}
          strokeWidth={1.1}
          className="tier-surface"
        />
        <polygon
          points={rightPoints}
          fill={palette.rightFill}
          stroke={palette.accent}
          strokeOpacity={0.58}
          strokeWidth={1.1}
          className="tier-surface"
        />

        {/* Optional live 3D front-bevel gauge */}
        {gaugePoints && (
          <polygon points={gaugePoints} fill={palette.accentSoft} opacity={0.9} />
        )}

        {/* Top face */}
        <polygon
          points={topPoints}
          fill={palette.topGradientId}
          stroke={selected ? "#f8fafc" : palette.accent}
          strokeWidth={selected ? 2.4 : 1.5}
          className="tier-surface node-top-rim"
        />

        {/* Specular inner bevel highlight */}
        <polygon
          points={isoPoly([
            [u0 + 6, v0 + 6, zTop],
            [u1 - 6, v0 + 6, zTop],
            [u1 - 6, v1 - 6, zTop],
            [u0 + 6, v1 - 6, zTop],
          ])}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={0.14}
          strokeWidth={1}
        />

        {/* Silicon die-tile etching */}
        {etchedTiles.map((pts, idx) => (
          <polygon
            key={idx}
            points={pts}
            fill={palette.accent}
            fillOpacity={0.06}
            stroke={palette.accentSoft}
            strokeOpacity={0.15}
            strokeWidth={0.8}
          />
        ))}

        {/* Crisp horizontal Retina typography + non-color tier symbol */}
        <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
          <text
            y={-15}
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="13"
            fontWeight="700"
            letterSpacing="0.05em"
          >
            {title}
          </text>
          <text
            y={-2}
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="10.5"
            fontWeight="500"
            letterSpacing="0.06em"
          >
            {subtitle}
          </text>
          <text
            y={15}
            textAnchor="middle"
            fill={palette.accentSoft}
            className="font-mono-tabular"
            fontSize="13.5"
            fontWeight="700"
          >
            {primaryMetric}
          </text>
          <text
            y={30}
            textAnchor="middle"
            fill="#cbd5e1"
            className="font-mono-tabular"
            fontSize="11"
          >
            {palette.symbol} {palette.shortLabel}
            {secondaryMetric ? ` • ${secondaryMetric}` : ""}
          </text>
        </g>
      </g>
    );
  },
);

ComponentNode.displayName = "ComponentNode";
