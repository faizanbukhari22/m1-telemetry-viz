import React from "react";
import type { LoadTier, SubsystemId } from "../types/telemetry";

export const ISO_ORIGIN_X = 690;
export const ISO_ORIGIN_Y = 120;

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
  topFill: string;
  leftFill: string;
  rightFill: string;
  glowOpacity: number;
  badgeBg: string;
  badgeText: string;
}

export const TIER_PALETTES: Record<LoadTier, TierPalette> = {
  idle: {
    accent: "#3b82f6",
    accentSoft: "#60a5fa",
    topFill: "#101b30",
    leftFill: "#0b1324",
    rightFill: "#0e172a",
    glowOpacity: 0.14,
    badgeBg: "rgba(59, 130, 246, 0.16)",
    badgeText: "#93c5fd",
  },
  nominal: {
    accent: "#10b981",
    accentSoft: "#22d3ee",
    topFill: "#0e2428",
    leftFill: "#09191d",
    rightFill: "#0c2024",
    glowOpacity: 0.24,
    badgeBg: "rgba(16, 185, 129, 0.16)",
    badgeText: "#6ee7b7",
  },
  elevated: {
    accent: "#f59e0b",
    accentSoft: "#fbbf24",
    topFill: "#2a1e0e",
    leftFill: "#1c1409",
    rightFill: "#24190c",
    glowOpacity: 0.34,
    badgeBg: "rgba(245, 158, 11, 0.18)",
    badgeText: "#fcd34d",
  },
  critical: {
    accent: "#ef4444",
    accentSoft: "#f87171",
    topFill: "#2f1116",
    leftFill: "#1f0a0e",
    rightFill: "#270e12",
    glowOpacity: 0.46,
    badgeBg: "rgba(239, 68, 68, 0.20)",
    badgeText: "#fca5a5",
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
    selected,
    onSelect,
  }) => {
    const palette = TIER_PALETTES[tier];
    const zTop = zBase + height;

    // Static outer glow halo on the base plane (animates opacity only — zero GPU blur cost)
    const pad = 7;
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

    // Center of top face for crisp horizontal typography
    const [cx, cy] = isoProject((u0 + u1) / 2, (v0 + v1) / 2, zTop);

    return (
      <g
        className="cursor-pointer select-none"
        onClick={() => onSelect(id)}
        role="button"
        tabIndex={0}
        aria-label={`${title}: ${primaryMetric}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(id);
          }
        }}
      >
        {/* Pre-rendered flat halo — transitions opacity only */}
        <polygon
          points={haloPoints}
          fill={palette.accent}
          className="tier-glow-layer"
          style={{ opacity: selected ? Math.min(0.6, palette.glowOpacity + 0.18) : palette.glowOpacity }}
        />

        {/* Extruded left & right faces */}
        <polygon
          points={leftPoints}
          fill={palette.leftFill}
          stroke={palette.accent}
          strokeOpacity={0.35}
          strokeWidth={1}
          className="tier-surface"
        />
        <polygon
          points={rightPoints}
          fill={palette.rightFill}
          stroke={palette.accent}
          strokeOpacity={0.5}
          strokeWidth={1}
          className="tier-surface"
        />

        {/* Top face */}
        <polygon
          points={topPoints}
          fill={palette.topFill}
          stroke={selected ? "#f8fafc" : palette.accent}
          strokeWidth={selected ? 2.2 : 1.5}
          className="tier-surface"
        />

        {/* Crisp inner top accent highlight */}
        <polygon
          points={isoPoly([
            [u0 + 6, v0 + 6, zTop],
            [u1 - 6, v0 + 6, zTop],
            [u1 - 6, v1 - 6, zTop],
            [u0 + 6, v1 - 6, zTop],
          ])}
          fill="none"
          stroke={palette.accentSoft}
          strokeOpacity={0.22}
          strokeWidth={1}
        />

        {/* Crisp horizontal label & live readout */}
        <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
          <text
            y={secondaryMetric ? -14 : -8}
            textAnchor="middle"
            className="fill-slate-100 text-[12px] font-semibold tracking-wide"
          >
            {title}
          </text>
          <text
            y={secondaryMetric ? -1 : 5}
            textAnchor="middle"
            className="fill-slate-400 text-[9.5px] tracking-wider uppercase"
          >
            {subtitle}
          </text>
          <text
            y={secondaryMetric ? 15 : 21}
            textAnchor="middle"
            fill={palette.accentSoft}
            className="font-mono-tabular text-[13px] font-bold"
          >
            {primaryMetric}
          </text>
          {secondaryMetric && (
            <text
              y={29}
              textAnchor="middle"
              className="font-mono-tabular fill-slate-300 text-[10px]"
            >
              {secondaryMetric}
            </text>
          )}
        </g>
      </g>
    );
  },
);

ComponentNode.displayName = "ComponentNode";
