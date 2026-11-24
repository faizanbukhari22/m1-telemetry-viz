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

export function getBlockUtil(block: ComputeBlock, utilView: UtilViewMode): number {
  if (utilView === "active" && block.active_utilization_pct != null) {
    return block.active_utilization_pct;
  }
  return block.utilization_pct;
}

export function getBlockTier(block: ComputeBlock, utilView: UtilViewMode): LoadTier {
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

function busDuration(intensity: number): string {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped < 0.03) return "4.5s";
  const seconds = 2.5 - clamped * 2.15;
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

  const umaIntensity = Math.min(
    1,
    frame.soc_power_watts / 22 +
      (frame.memory.pressure_pct / 100) * 0.45 +
      (frame.memory.swap_used_gb / 4) * 0.25,
  );
  const umaDuration = busDuration(umaIntensity);
  const umaTier = highestTier(frame.memory.tier, gpuTier, pTier);
  const umaColor = TIER_PALETTES[umaTier].accentSoft;

  const ssdTotal = frame.ssd.read_mb_s + frame.ssd.write_mb_s;
  const ssdIntensity = Math.min(1, ssdTotal / 2200);
  const ssdDuration = busDuration(ssdIntensity);
  const ssdColor = TIER_PALETTES[frame.ssd.tier].accentSoft;

  const netTotal = frame.network.read_mb_s + frame.network.write_mb_s;
  const netIntensity = Math.min(1, netTotal / 120);
  const netDuration = busDuration(netIntensity);
  const netColor = TIER_PALETTES[frame.network.tier].accentSoft;

  const slcTier = highestTier(pTier, gpuTier, frame.memory.tier);
  const gpuVramUse = frame.memory.gpu_in_use_gb ?? 0;

  const gridLines: string[] = [];
  for (let u = -80; u <= 760; u += 60) {
    gridLines.push(isoPath([[u, -60, 0], [u, 580, 0]]));
  }
  for (let v = -60; v <= 580; v += 60) {
    gridLines.push(isoPath([[-80, v, 0], [760, v, 0]]));
  }

  const umaLanes = [230, 285, 340, 395, 450].map((u) =>
    isoPath([[u, 85, 8], [u, 158, 8]]),
  );
  const nvmeLanes = [365, 405, 445, 485].map((v) =>
    isoPath([[72, v, 8], [158, v, 8]]),
  );
  const ioLanes = [300, 350, 400].map((v) =>
    isoPath([[552, v, 8], [598, v, 8]]),
  );

  const [socLabelX, socLabelY] = isoProject(355, 514, 20);
  const [umaLabelX, umaLabelY] = isoProject(340, 120, 10);
  const [nvmeLabelX, nvmeLabelY] = isoProject(115, 338, 10);
  const [ioLabelX, ioLabelY] = isoProject(575, 272, 10);

  const train = frame.training_step;

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden px-3 py-2">
      {/* Optional Live Training Step Travel-Time Banner */}
      {train && (
        <div className="mb-1.5 flex w-full max-w-[960px] flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/35 bg-[#111827]/90 px-4 py-2 backdrop-blur-md">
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
            <span className="text-slate-500">→</span>
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">
              GPU Fwd/Bwd <strong className="text-amber-300">{train.forward_backward_ms}ms</strong>
            </span>
            <span className="text-slate-500">→</span>
            <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
              UMA Sync <strong className="text-emerald-300">{train.optimizer_sync_ms}ms</strong>
            </span>
            {train.tokens_per_sec != null && (
              <span className="rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 font-bold text-cyan-200">
                {train.tokens_per_sec} tok/s
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <svg
          viewBox="0 0 1400 780"
          className="h-full w-full max-w-[1360px]"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Apple M1 3D Isometric Silicon Hardware Telemetry Board"
        >
          <defs>
            <radialGradient id="soc-ambient" cx="50%" cy="54%" r="48%">
              <stop offset="0%" stopColor="#1e3a5f" stopOpacity="0.38" />
              <stop offset="65%" stopColor="#0d1628" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#090d16" stopOpacity="0" />
            </radialGradient>

            <linearGradient id="pkg-top" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#182236" />
              <stop offset="100%" stopColor="#0d1424" />
            </linearGradient>
            <linearGradient id="pkg-left" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0e1525" />
              <stop offset="100%" stopColor="#060a13" />
            </linearGradient>
            <linearGradient id="pkg-right" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#1c2942" />
              <stop offset="100%" stopColor="#0b1120" />
            </linearGradient>

            <linearGradient id="grad-idle" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1a2c4e" />
              <stop offset="100%" stopColor="#0f1b33" />
            </linearGradient>
            <linearGradient id="grad-nominal" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#13393d" />
              <stop offset="100%" stopColor="#0b2228" />
            </linearGradient>
            <linearGradient id="grad-elevated" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#452d12" />
              <stop offset="100%" stopColor="#271909" />
            </linearGradient>
            <linearGradient id="grad-critical" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4c1720" />
              <stop offset="100%" stopColor="#290b11" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width="1400" height="780" fill="url(#soc-ambient)" />

          {/* Subtle isometric PCB grid */}
          <g stroke="#1e293b" strokeWidth="0.8" strokeOpacity="0.38" fill="none">
            {gridLines.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>

          {/* UMA Multi-Lane Bus */}
          <g>
            {umaLanes.map((d, idx) => (
              <g key={`uma-${idx}`}>
                <path d={d} fill="none" stroke="#1e293b" strokeWidth="4.5" strokeLinecap="round" />
                <path
                  d={d}
                  fill="none"
                  stroke={umaColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className={idx % 2 === 0 ? "bus-trace-animated" : "bus-trace-animated-reverse"}
                  style={{
                    animationDuration: umaDuration,
                    opacity: umaIntensity < 0.05 ? 0.35 : 0.92,
                  }}
                />
              </g>
            ))}
            <text
              x={umaLabelX}
              y={umaLabelY - 6}
              textAnchor="middle"
              fill="#94a3b8"
              className="font-mono-tabular"
              fontSize="11"
              letterSpacing="0.12em"
            >
              UMA FABRIC (PROXY)
            </text>
          </g>

          {/* PCIe / NVMe Bus */}
          <g>
            {nvmeLanes.map((d, idx) => (
              <g key={`nvme-${idx}`}>
                <path d={d} fill="none" stroke="#1e293b" strokeWidth="4.5" strokeLinecap="round" />
                <path
                  d={d}
                  fill="none"
                  stroke={ssdColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className={idx % 2 === 0 ? "bus-trace-animated" : "bus-trace-animated-reverse"}
                  style={{
                    animationDuration: ssdDuration,
                    animationPlayState: ssdTotal < 0.5 ? "paused" : "running",
                    opacity: ssdTotal < 0.5 ? 0.25 : 0.92,
                  }}
                />
              </g>
            ))}
            <text
              x={nvmeLabelX}
              y={nvmeLabelY}
              textAnchor="middle"
              fill="#94a3b8"
              className="font-mono-tabular"
              fontSize="11"
              letterSpacing="0.08em"
            >
              NVMe • {formatRate(ssdTotal)}
            </text>
          </g>

          {/* External I/O Bus */}
          <g>
            {ioLanes.map((d, idx) => (
              <g key={`io-${idx}`}>
                <path d={d} fill="none" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" />
                <path
                  d={d}
                  fill="none"
                  stroke={netColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  className={idx % 2 === 0 ? "bus-trace-animated" : "bus-trace-animated-reverse"}
                  style={{
                    animationDuration: netDuration,
                    animationPlayState: netTotal < 0.05 ? "paused" : "running",
                    opacity: netTotal < 0.05 ? 0.25 : 0.9,
                  }}
                />
              </g>
            ))}
            <text
              x={ioLabelX + 28}
              y={ioLabelY - 6}
              textAnchor="middle"
              fill="#94a3b8"
              className="font-mono-tabular"
              fontSize="11"
              letterSpacing="0.08em"
            >
              I/O • {formatRate(netTotal)}
            </text>
          </g>

          {/* TOP-RIGHT: Twin Stacked 16 GB Unified Memory */}
          <ComponentNode
            id="memory"
            u0={205}
            v0={-12}
            u1={485}
            v1={85}
            zBase={0}
            height={32}
            title="UNIFIED MEMORY (2× 8GB)"
            subtitle="16 GB LPDDR4X-4266 • UMA"
            primaryMetric={`${frame.memory.used_gb.toFixed(1)} / ${frame.memory.total_gb.toFixed(0)} GB (${frame.memory.pressure_pct.toFixed(0)}%)`}
            secondaryMetric={`SWAP ${frame.memory.swap_used_gb.toFixed(2)} GB`}
            tier={frame.memory.tier}
            etchedGrid={[2, 1]}
            gaugePct={frame.memory.pressure_pct}
            selected={selectedId === "memory"}
            onSelect={onSelect}
          />

          {/* LEFT: Twin NAND Flash SSD Array */}
          <ComponentNode
            id="nand"
            u0={-48}
            v0={270}
            u1={72}
            v1={505}
            zBase={0}
            height={28}
            title="NAND FLASH SSD"
            subtitle="TWIN NVMe MODULES"
            primaryMetric={`R ${formatRate(frame.ssd.read_mb_s)}`}
            secondaryMetric={`W ${formatRate(frame.ssd.write_mb_s)}`}
            tier={frame.ssd.tier}
            etchedGrid={[1, 2]}
            gaugePct={Math.min(100, (ssdTotal / 2500) * 100)}
            selected={selectedId === "nand"}
            onSelect={onSelect}
          />

          {/* CENTER: 3D Apple M1 Silicon Interposer Package */}
          <g>
            <polygon
              points={isoPoly([[166, 166, 0], [558, 166, 0], [558, 528, 0], [166, 528, 0]])}
              fill="#02040a"
              opacity={0.7}
            />
            <polygon
              points={isoPoly([[158, 522, 20], [552, 522, 20], [552, 522, 0], [158, 522, 0]])}
              fill="url(#pkg-left)"
              stroke="#334155"
              strokeWidth="1.3"
            />
            <polygon
              points={isoPoly([[552, 158, 20], [552, 522, 20], [552, 522, 0], [552, 158, 0]])}
              fill="url(#pkg-right)"
              stroke="#475569"
              strokeWidth="1.3"
            />
            <polygon
              points={isoPoly([[158, 158, 20], [552, 158, 20], [552, 522, 20], [158, 522, 20]])}
              fill="url(#pkg-top)"
              stroke="#38bdf8"
              strokeOpacity="0.45"
              strokeWidth="1.8"
            />
            <polygon
              points={isoPoly([[166, 166, 20], [544, 166, 20], [544, 514, 20], [166, 514, 20]])}
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.08"
              strokeWidth="1"
            />
            <text
              x={socLabelX - 20}
              y={socLabelY + 22}
              textAnchor="middle"
              fill="#94a3b8"
              className="font-mono-tabular"
              fontSize="11.5"
              fontWeight="600"
              letterSpacing="0.18em"
            >
              APPLE M1 SILICON PACKAGE • {frame.soc_power_watts.toFixed(1)} W
            </text>
          </g>

          {/* SoC 3D Sub-Dies (Painter's Order: back-to-front) */}
          <ComponentNode
            id="p_cluster"
            u0={178}
            v0={178}
            u1={294}
            v1={326}
            zBase={20}
            height={36}
            title="P-CLUSTER"
            subtitle="4× FIRESTORM"
            primaryMetric={`${pUtil.toFixed(0)}% • ${frame.p_cluster.freq_mhz} MHz`}
            secondaryMetric={`${frame.p_cluster.power_watts.toFixed(1)} W`}
            tier={pTier}
            etchedGrid={[2, 2]}
            gaugePct={pUtil}
            selected={selectedId === "p_cluster"}
            onSelect={onSelect}
          />

          <ComponentNode
            id="gpu"
            u0={314}
            v0={178}
            u1={432}
            v1={326}
            zBase={20}
            height={38}
            title="APPLE GPU"
            subtitle="8-CORE METAL"
            primaryMetric={`${gpuUtil.toFixed(0)}% • ${frame.gpu.freq_mhz} MHz`}
            secondaryMetric={
              gpuVramUse > 0
                ? `${gpuVramUse.toFixed(1)}G VRAM`
                : `${frame.gpu.power_watts.toFixed(1)} W`
            }
            tier={gpuTier}
            etchedGrid={[2, 4]}
            gaugePct={gpuVramUse > 0 ? Math.min(100, (gpuVramUse / 12) * 100) : gpuUtil}
            selected={selectedId === "gpu"}
            onSelect={onSelect}
          />

          <ComponentNode
            id="ane"
            u0={450}
            v0={178}
            u1={536}
            v1={326}
            zBase={20}
            height={32}
            title="ANE"
            subtitle="16-CORE ML"
            primaryMetric={`${frame.ane_power_watts.toFixed(2)} W`}
            secondaryMetric="COREML"
            tier={frame.ane_tier}
            etchedGrid={[2, 2]}
            gaugePct={Math.min(100, (frame.ane_power_watts / 6) * 100)}
            selected={selectedId === "ane"}
            onSelect={onSelect}
          />

          <ComponentNode
            id="ssd_ctrl"
            u0={178}
            v0={348}
            u1={294}
            v1={496}
            zBase={20}
            height={26}
            title="SSD CTRL"
            subtitle="NVMe / AES DMA"
            primaryMetric={formatRate(ssdTotal)}
            secondaryMetric="PCIe GEN4"
            tier={frame.ssd.tier}
            etchedGrid={[2, 1]}
            selected={selectedId === "ssd_ctrl"}
            onSelect={onSelect}
          />

          <ComponentNode
            id="slc"
            u0={314}
            v0={348}
            u1={432}
            v1={496}
            zBase={20}
            height={24}
            title="SLC FABRIC"
            subtitle="SHARED CACHE HUB"
            primaryMetric={`${frame.memory.power_watts.toFixed(2)} W DRAM`}
            secondaryMetric={`SoC ${frame.soc_power_watts.toFixed(1)} W`}
            tier={slcTier}
            etchedGrid={[2, 2]}
            selected={selectedId === "slc"}
            onSelect={onSelect}
          />

          <ComponentNode
            id="e_cluster"
            u0={450}
            v0={348}
            u1={536}
            v1={496}
            zBase={20}
            height={30}
            title="E-CLUSTER"
            subtitle="4× ICESTORM"
            primaryMetric={`${eUtil.toFixed(0)}%`}
            secondaryMetric={`${frame.e_cluster.freq_mhz} MHz`}
            tier={eTier}
            etchedGrid={[2, 2]}
            gaugePct={eUtil}
            selected={selectedId === "e_cluster"}
            onSelect={onSelect}
          />

          {/* BOTTOM-RIGHT: Thunderbolt / Wi-Fi / BT */}
          <ComponentNode
            id="io_complex"
            u0={598}
            v0={250}
            u1={706}
            v1={468}
            zBase={0}
            height={26}
            title="TB4 / WI-FI / BT"
            subtitle="EXTERNAL I/O"
            primaryMetric={`RX ${formatRate(frame.network.read_mb_s)}`}
            secondaryMetric={`TX ${formatRate(frame.network.write_mb_s)}`}
            tier={frame.network.tier}
            etchedGrid={[1, 2]}
            selected={selectedId === "io_complex"}
            onSelect={onSelect}
          />
        </svg>
      </div>
    </div>
  );
};
