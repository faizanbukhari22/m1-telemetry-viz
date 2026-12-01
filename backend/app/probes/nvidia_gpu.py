from __future__ import annotations

import asyncio
import logging
import shutil
import subprocess
from typing import Literal

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

logger = logging.getLogger(__name__)

_QUERY_FIELDS = (
    "index,name,utilization.gpu,clocks.gr,power.draw,temperature.gpu,"
    "memory.used,memory.total"
)


def _safe_float(val: str) -> float | None:
    cleaned = val.strip()
    if not cleaned or cleaned.upper() in ("N/A", "[N/A]", "NOT SUPPORTED"):
        return None
    return float(cleaned)


def parse_nvidia_csv_line(
    line: str,
) -> tuple[int, str, NodeMetrics, NodeMetrics]:
    """Parse one `nvidia-smi --format=csv,noheader,nounits` line into GPU + VRAM metrics."""
    parts = [p.strip() for p in line.split(",")]
    idx = int(parts[0])
    name = parts[1]
    util = _safe_float(parts[2]) or 0.0
    freq = _safe_float(parts[3])
    power = _safe_float(parts[4])
    temp = _safe_float(parts[5])
    mem_used_mib = _safe_float(parts[6]) or 0.0
    mem_total_mib = max(1.0, _safe_float(parts[7]) or 1.0)

    used_gb = round(max(0.0, mem_used_mib) / 1024.0, 2)
    total_gb = round(mem_total_mib / 1024.0, 2)
    vram_pct = round(max(0.0, min(100.0, (mem_used_mib / mem_total_mib) * 100.0)), 1)
    clamped_util = round(max(0.0, min(100.0, util)), 1)

    gpu_metrics = NodeMetrics(
        utilization_pct=clamped_util,
        freq_mhz=max(0, int(round(freq))) if freq is not None else None,
        power_watts=round(max(0.0, power), 2) if power is not None else None,
        temp_c=round(max(0.0, min(130.0, temp)), 1) if temp is not None else None,
        tier=classify_tier(clamped_util),
    )
    vram_metrics = NodeMetrics(
        utilization_pct=vram_pct,
        used_gb=used_gb,
        total_gb=total_gb,
        tier=classify_tier(vram_pct),
    )
    return idx, name, gpu_metrics, vram_metrics


class NvidiaGpuProbe:
    """NVIDIA discrete GPU probe backed by streaming `nvidia-smi` CSV output."""

    probe_id: str = "nvidia_gpu"
    probe_api_version: Literal[1] = 1

    def __init__(self, read_timeout_s: float = 5.0, restart_backoff_s: float = 1.0) -> None:
        self._read_timeout_s = read_timeout_s
        self._restart_backoff_s = restart_backoff_s
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[None] | None = None
        self._latest_nodes: dict[str, NodeMetrics] = {}

    def is_supported(self) -> bool:
        return shutil.which("nvidia-smi") is not None

    async def discover(self) -> ProbeDiscoveryResult:
        try:
            out = subprocess.check_output(
                [
                    "nvidia-smi",
                    f"--query-gpu={_QUERY_FIELDS}",
                    "--format=csv,noheader,nounits",
                ],
                text=True,
                timeout=1.5,
            )
        except (subprocess.SubprocessError, OSError) as exc:
            logger.warning("nvidia-smi discovery failed: %s", exc)
            return ProbeDiscoveryResult(nodes=[])

        nodes: list[HardwareNode] = []
        for raw_line in out.strip().splitlines():
            if not raw_line.strip():
                continue
            idx, name, gpu_m, vram_m = parse_nvidia_csv_line(raw_line)
            self._latest_nodes[f"gpu.{idx}"] = gpu_m
            self._latest_nodes[f"mem.vram.{idx}"] = vram_m
            nodes.append(
                HardwareNode(
                    id=f"gpu.{idx}",
                    kind="gpu",
                    label=name,
                    vendor="nvidia",
                    specs={"index": idx},
                    capabilities=["utilization", "freq", "power", "temp"],
                )
            )
            nodes.append(
                HardwareNode(
                    id=f"mem.vram.{idx}",
                    kind="memory",
                    label=f"GPU {idx} VRAM ({round(vram_m.total_gb or 0)} GB)",
                    vendor="nvidia",
                    specs={"capacity_gb": vram_m.total_gb or 0.0, "gpu_index": idx},
                    capabilities=["utilization", "memory"],
                )
            )
        return ProbeDiscoveryResult(nodes=nodes)

    async def start(self) -> None:
        if self._reader_task is not None and not self._reader_task.done():
            return
        self._reader_task = asyncio.create_task(
            self._watch_loop(), name="nvidia-smi-probe"
        )

    async def _watch_loop(self) -> None:
        backoff = self._restart_backoff_s
        while True:
            try:
                self._proc = await asyncio.create_subprocess_exec(
                    "nvidia-smi",
                    f"--query-gpu={_QUERY_FIELDS}",
                    "--format=csv,noheader,nounits",
                    "-l",
                    "1",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                assert self._proc.stdout is not None
                backoff = self._restart_backoff_s
                while True:
                    line = await asyncio.wait_for(
                        self._proc.stdout.readline(), timeout=self._read_timeout_s
                    )
                    if not line:
                        break
                    text = line.decode("utf-8", errors="ignore").strip()
                    if not text:
                        continue
                    idx, _, gpu_m, vram_m = parse_nvidia_csv_line(text)
                    self._latest_nodes[f"gpu.{idx}"] = gpu_m
                    self._latest_nodes[f"mem.vram.{idx}"] = vram_m
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("nvidia-smi probe restarting after error: %s", exc)
            finally:
                await self._terminate_proc()
            await asyncio.sleep(backoff)
            backoff = min(15.0, backoff * 2.0)

    async def _terminate_proc(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            try:
                self._proc.terminate()
                await asyncio.wait_for(self._proc.wait(), timeout=1.5)
            except ProcessLookupError:
                pass
            except asyncio.TimeoutError:
                try:
                    self._proc.kill()
                    await self._proc.wait()
                except ProcessLookupError:
                    pass
        self._proc = None

    async def sample(self) -> ProbeSample:
        return ProbeSample(nodes=dict(self._latest_nodes))

    async def stop(self) -> None:
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        await self._terminate_proc()
