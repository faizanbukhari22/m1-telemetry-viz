import React from "react";
import type {
  ComputeBlock,
  LoadTier,
  SubsystemId,
  TelemetryFrame,
  UtilViewMode,
} from "../types/telemetry";
import {
  ComponentNode,
  TIER_PALETTES,
  isoPoly,
  isoProject,
} from "./ComponentNode";

interface IsometricBoardProps {
  frame: TelemetryFrame;
  utilView: UtilViewMode;
  selectedId: SubsystemId | null;
  onSelect: (id: SubsystemId) => void;
}

function getBlockUtil(block: ComputeBlock, utilView: UtilViewMode): number {
  if (utilView === "active" && block.active_utilization_pct != null) {
    return block.active_utilization_pct;
  }
  return block.utilization_pct;
}

function getBlockTier(block: ComputeBlock, utilView: UtilViewMode): LoadTier {
  if (utilView === "scaled") return block.tier;
  const util = getBlockUtil(block, utilView);
  const temp = block.temp_c;
  if (util >= 85 || (temp !== null && temp >= 85)) return "critical";
  if (util >= 60 || (temp !== null && temp > 75)) return "elevated";
  if (util >= 15) return "nominal";
  return "idle";
}

function isoPath(points: Array<[number, number, number]>): string {
  return points
    .map(([u, v, z], idx) => {
      const [x, y] = isoProject(u, v, z);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** Map load intensity [0..1] to CSS animation-duration (seconds). Faster = shorter duration. */
function busDuration(intensity: number): string {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped < 0.03) return "4.5s";
  const seconds = 2.6 - clamped * 2.25; // 2.6s (slow) down to 0.35s (saturated)
  return `${seconds.toFixed(2)}s`;
}

function highestTier(...tiers: LoadTier[]): LoadTier {
  const rank: Record<LoadTier, number> = {
    idle: 0,
    nominal: 1,
    elevated: 2,
    critical: 3,
  };
  return tiers.reduce((best, cur) => (rank[cur] > rank[best] ? cur : best), "idle");
}

function formatRate(mb: number): string {
  if (mb >= 1000) return `${(mb / 1000).toFixed(2)} GB/s`;
  if (mb >= 10) return `${mb.toFixed(0)} MB/s`;
  return `${mb.toFixed(1)} MB/s`;
}

export const IsometricBoard: React.FC<IsometricBoardProps> = ({
  frame,
  utilView,
  selectedId,
  onSelect,
}) => {
  const pUtil = getBlockUtil(frame.p_cluster, utilView);
  const pTier = getBlockTier(frame.p_cluster, utilView);
  const eUtil = getBlockUtil(frame.e_cluster, utilView);
  const eTier = getBlockTier(frame.e_cluster, utilView);
  const gpuUtil = getBlockUtil(frame.gpu, utilView);
  const gpuTier = getBlockTier(frame.gpu, utilView);

  // UMA bus visual proxy: driven by combined SoC power + memory pressure/swap (honest proxy)
  const umaIntensity = Math.min(
    1,
    frame.soc_power_watts / 22 +
      (frame.memory.pressure_pct / 100) * 0.45 +
      (frame.memory.swap_used_gb / 4) * 0.25,
  );
  const umaDuration = busDuration(umaIntensity);
  const umaTier = highestTier(frame.memory.tier, gpuTier, pTier);
  const umaColor = TIER_PALETTES[umaTier].accentSoft;

  // NVMe PCIe bus driven by real SSD R+W throughput
  const ssdTotal = frame.ssd.read_mb_s + frame.ssd.write_mb_s;
  const ssdIntensity = Math.min(1, ssdTotal / 2200);
  const ssdDuration = busDuration(ssdIntensity);
  const ssdColor = TIER_PALETTES[frame.ssd.tier].accentSoft;

  // External I/O bus driven by real Network R+W throughput
  const netTotal = frame.network.read_mb_s + frame.network.write_mb_s;
  const netIntensity = Math.min(1, netTotal / 120);
  const netDuration = busDuration(netIntensity);
  const netColor = TIER_PALETTES[frame.network.tier].accentSoft;

  // SLC fabric reflects highest active compute/memory tier
  const slcTier = highestTier(pTier, gpuTier, frame.memory.tier);

  // Subtle background isometric grid lines
  const gridLines: string[] = [];
  for (let u = -80; u <= 760; u += 60) {
    gridLines.push(isoPath([[u, -60, 0], [u, 580, 0]]));
  }
  for (let v = -60; v <= 580; v += 60) {
    gridLines.push(isoPath([[-80, v, 0], [760, v, 0]]));
  }

  // Multi-lane UMA bus traces (Unified Memory <-> SoC)
  const umaLanes = [235, 290, 345, 400, 455].map((u) =>
    isoPath([
      [u, 85, 6],
      [u, 160, 6],
    ]),
  );

  // PCIe/NVMe bus traces (NAND Flash <-> SSD Controller)
  const nvmeLanes = [365, 405, 445, 485].map((v) =>
    isoPath([
      [70, v, 6],
      [160, v, 6],
    ]),
  );

  // Thunderbolt / Wi-Fi / BT bus traces (SoC <-> I/O Complex)
  const ioLanes = [305, 355, 405].map((v) =>
    isoPath([
      [550, v, 6],
      [595, v, 6],
    ]),
  );

  // Internal SoC fabric traces connecting compute blocks to SLC
  const internalFabricPaths = [
    isoPath([[250, 325, 17], [250, 350, 17]]),
    isoPath([[372, 325, 17], [372, 350, 17]]),
    isoPath([[490, 325, 17], [490, 350, 17]]),
    isoPath([[295, 422, 17], [315, 422, 17]]),
    isoPath([[430, 422, 17], [450, 422, 17]]),
  ];

  // SoC package baseplate coordinates
  const socBaseTop = isoPoly([
    [160, 160, 16],
    [550, 160, 16],
    [550, 520, 16],
    [160, 520, 16],
  ]);
  const socBaseLeft = isoPoly([
    [160, 520, 16],
    [550, 520, 16],
    [550, 520, 0],
    [160, 520, 0],
  ]);
  const socBaseRight = isoPoly([
    [550, 160, 16],
    [550, 520, 16],
    [550, 520, 0],
    [550, 160, 0],
  ]);

  const [socLabelX, socLabelY] = isoProject(355, 512, 16);
  const [umaLabelX, umaLabelY] = isoProject(345, 122, 8);
  const [nvmeLabelX, nvmeLabelY] = isoProject(115, 340, 8);
  const [ioLabelX, ioLabelY] = isoProject(572, 275, 8);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <svg
        viewBox="0 0 1400 800"
        className="h-full w-full max-h-[calc(100vh-2rem)] max-w-[1400px]"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Apple M1 Isometric Hardware Telemetry Board"
      >
        <defs>
          <radialGradient id="board-vignette" cx="50%" cy="52%" r="55%">
            <stop offset="0%" stopColor="#0f1b33" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#060911" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle ambient board backdrop */}
        <rect x="0" y="0" width="1400" height="800" fill="url(#board-vignette)" />

        {/* Subtle isometric PCB grid */}
        <g stroke="#1e293b" strokeWidth="0.75" strokeOpacity="0.32" fill="none">
          {gridLines.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>

        {/* === BUS TRACES (rendered under elevated blocks) === */}

        {/* UMA Multi-Lane Bus (Unified Memory <-> SoC) */}
        <g>
          {umaLanes.map((d, idx) => (
            <g key={`uma-${idx}`}>
              <path
                d={d}
                fill="none"
                stroke="#1e293b"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke={umaColor}
                strokeWidth="2.2"
                strokeLinecap="round"
                className={
                  idx % 2 === 0
                    ? "bus-trace-animated"
                    : "bus-trace-animated-reverse"
                }
                style={{
                  animationDuration: umaDuration,
                  opacity: umaIntensity < 0.05 ? 0.35 : 0.9,
                }}
              />
            </g>
          ))}
          <text
            x={umaLabelX}
            y={umaLabelY - 6}
            textAnchor="middle"
            className="font-mono-tabular fill-slate-400 text-[10px] tracking-widest uppercase"
          >
            UMA FABRIC (PROXY)
          </text>
        </g>

        {/* PCIe / NVMe Bus (NAND Flash <-> SSD Controller) */}
        <g>
          {nvmeLanes.map((d, idx) => (
            <g key={`nvme-${idx}`}>
              <path
                d={d}
                fill="none"
                stroke="#1e293b"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke={ssdColor}
                strokeWidth="2.2"
                strokeLinecap="round"
                className={
                  idx % 2 === 0
                    ? "bus-trace-animated"
                    : "bus-trace-animated-reverse"
                }
                style={{
                  animationDuration: ssdDuration,
                  animationPlayState: ssdTotal < 0.5 ? "paused" : "running",
                  opacity: ssdTotal < 0.5 ? 0.25 : 0.9,
                }}
              />
            </g>
          ))}
          <text
            x={nvmeLabelX}
            y={nvmeLabelY}
            textAnchor="middle"
            className="font-mono-tabular fill-slate-400 text-[10px] tracking-widest uppercase"
          >
            NVMe PCIe • {formatRate(ssdTotal)}
          </text>
        </g>

        {/* External I/O Bus (SoC <-> Thunderbolt / Wi-Fi / BT) */}
        <g>
          {ioLanes.map((d, idx) => (
            <g key={`io-${idx}`}>
              <path
                d={d}
                fill="none"
                stroke="#1e293b"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke={netColor}
                strokeWidth="2"
                strokeLinecap="round"
                className={
                  idx % 2 === 0
                    ? "bus-trace-animated"
                    : "bus-trace-animated-reverse"
                }
                style={{
                  animationDuration: netDuration,
                  animationPlayState: netTotal < 0.05 ? "paused" : "running",
                  opacity: netTotal < 0.05 ? 0.25 : 0.9,
                }}
              />
            </g>
          ))}
          <text
            x={ioLabelX + 32}
            y={ioLabelY - 6}
            textAnchor="middle"
            className="font-mono-tabular fill-slate-400 text-[10px] tracking-widest uppercase"
          >
            I/O • {formatRate(netTotal)}
          </text>
        </g>

        {/* === TOP-RIGHT: UNIFIED MEMORY (16 GB LPDDR4X) === */}
        <ComponentNode
          id="memory"
          u0={210}
          v0={-10}
          u1={480}
          v1={85}
          zBase={0}
          height={26}
          title="UNIFIED MEMORY"
          subtitle="16 GB LPDDR4X-4266 • UMA"
          primaryMetric={`${frame.memory.used_gb.toFixed(1)} / ${frame.memory.total_gb.toFixed(0)} GB`}
          secondaryMetric={`PRESSURE ${frame.memory.pressure_pct.toFixed(0)}% • SWAP ${frame.memory.swap_used_gb.toFixed(2)} GB`}
          tier={frame.memory.tier}
          selected={selectedId === "memory"}
          onSelect={onSelect}
        />

        {/* === LEFT: NAND FLASH SSD ARRAY === */}
        <ComponentNode
          id="nand"
          u0={-45}
          v0={270}
          u1={70}
          v1={505}
          zBase={0}
          height={24}
          title="NAND FLASH SSD"
          subtitle="NVMe STORAGE ARRAY"
          primaryMetric={`R ${formatRate(frame.ssd.read_mb_s)}`}
          secondaryMetric={`W ${formatRate(frame.ssd.write_mb_s)}`}
          tier={frame.ssd.tier}
          selected={selectedId === "nand"}
          onSelect={onSelect}
        />

        {/* === CENTER: APPLE M1 SoC PACKAGE SUBSTRATE === */}
        <g>
          <polygon
            points={socBaseLeft}
            fill="#070c17"
            stroke="#334155"
            strokeWidth="1.2"
          />
          <polygon
            points={socBaseRight}
            fill="#0b1222"
            stroke="#334155"
            strokeWidth="1.2"
          />
          <polygon
            points={socBaseTop}
            fill="#0c1426"
            stroke="#38bdf8"
            strokeOpacity="0.35"
            strokeWidth="1.6"
          />
          <text
            x={socLabelX - 18}
            y={socLabelY + 20}
            textAnchor="middle"
            className="font-mono-tabular fill-slate-400 text-[10.5px] font-semibold tracking-[0.2em] uppercase"
          >
            APPLE M1 SoC • {frame.soc_power_watts.toFixed(2)} W
          </text>

          {/* Internal SoC Fabric Interconnects */}
          <g stroke={umaColor} strokeWidth="1.8" strokeOpacity="0.45" fill="none">
            {internalFabricPaths.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
        </g>

        {/* === SoC SUB-BLOCKS (Painter's Order: back-to-front by u+v) === */}

        {/* Row 1 (Back): P-Cluster, GPU, ANE */}
        <ComponentNode
          id="p_cluster"
          u0={180}
          v0={180}
          u1={295}
          v1={325}
          zBase={16}
          height={30}
          title="P-CLUSTER"
          subtitle="4× FIRESTORM"
          primaryMetric={`${pUtil.toFixed(0)}% • ${frame.p_cluster.freq_mhz} MHz`}
          secondaryMetric={`${frame.p_cluster.power_watts.toFixed(2)} W${frame.p_cluster.temp_c !== null ? ` • ${frame.p_cluster.temp_c.toFixed(0)}°C` : ""}`}
          tier={pTier}
          selected={selectedId === "p_cluster"}
          onSelect={onSelect}
        />

        <ComponentNode
          id="gpu"
          u0={315}
          v0={180}
          u1={430}
          v1={325}
          zBase={16}
          height={30}
          title="APPLE GPU"
          subtitle="8-CORE METAL"
          primaryMetric={`${gpuUtil.toFixed(0)}% • ${frame.gpu.freq_mhz} MHz`}
          secondaryMetric={`${frame.gpu.power_watts.toFixed(2)} W${frame.gpu.temp_c !== null ? ` • ${frame.gpu.temp_c.toFixed(0)}°C` : ""}`}
          tier={gpuTier}
          selected={selectedId === "gpu"}
          onSelect={onSelect}
        />

        <ComponentNode
          id="ane"
          u0={450}
          v0={180}
          u1={535}
          v1={325}
          zBase={16}
          height={28}
          title="ANE"
          subtitle="16-CORE ML"
          primaryMetric={`${frame.ane_power_watts.toFixed(2)} W`}
          secondaryMetric={frame.ane_tier.toUpperCase()}
          tier={frame.ane_tier}
          selected={selectedId === "ane"}
          onSelect={onSelect}
        />

        {/* Row 2 (Front): SSD Controller, SLC, E-Cluster */}
        <ComponentNode
          id="ssd_ctrl"
          u0={180}
          v0={350}
          u1={295}
          v1={495}
          zBase={16}
          height={24}
          title="SSD CTRL"
          subtitle="NVMe / AES DMA"
          primaryMetric={formatRate(ssdTotal)}
          secondaryMetric={`R ${frame.ssd.read_mb_s.toFixed(0)} / W ${frame.ssd.write_mb_s.toFixed(0)}`}
          tier={frame.ssd.tier}
          selected={selectedId === "ssd_ctrl"}
          onSelect={onSelect}
        />

        <ComponentNode
          id="slc"
          u0={315}
          v0={350}
          u1={430}
          v1={495}
          zBase={16}
          height={22}
          title="SLC FABRIC"
          subtitle="SHARED CACHE HUB"
          primaryMetric={`${frame.memory.power_watts.toFixed(2)} W RAM`}
          secondaryMetric={`SoC ${frame.soc_power_watts.toFixed(1)} W`}
          tier={slcTier}
          selected={selectedId === "slc"}
          onSelect={onSelect}
        />

        <ComponentNode
          id="e_cluster"
          u0={450}
          v0={350}
          u1={535}
          v1={495}
          zBase={16}
          height={26}
          title="E-CLUSTER"
          subtitle="4× ICESTORM"
          primaryMetric={`${eUtil.toFixed(0)}%`}
          secondaryMetric={`${frame.e_cluster.freq_mhz} MHz • ${frame.e_cluster.power_watts.toFixed(2)} W`}
          tier={eTier}
          selected={selectedId === "e_cluster"}
          onSelect={onSelect}
        />

        {/* === BOTTOM-RIGHT: THUNDERBOLT / USB-C & WI-FI / BT === */}
        <ComponentNode
          id="io_complex"
          u0={595}
          v0={250}
          u1={705}
          v1={470}
          zBase={0}
          height={22}
          title="TB4 / WI-FI / BT"
          subtitle="EXTERNAL I/O & NET"
          primaryMetric={`RX ${formatRate(frame.network.read_mb_s)}`}
          secondaryMetric={`TX ${formatRate(frame.network.write_mb_s)}`}
          tier={frame.network.tier}
          selected={selectedId === "io_complex"}
          onSelect={onSelect}
        />
      </svg>
    </div>
  );
};
