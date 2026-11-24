from __future__ import annotations

import asyncio
import json
import logging
import platform
import shutil
import subprocess
from typing import Any, Literal

import psutil

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

logger = logging.getLogger(__name__)

# (E-cluster peak MHz, P-cluster peak MHz, GPU peak MHz)
APPLE_SILICON_CLOCKS: dict[str, tuple[int, int, int]] = {
    "M1": (2064, 3204, 1278),
    "M2": (2424, 3504, 1398),
    "M3": (2748, 4056, 1380),
    "M4": (2892, 4404, 1470),
}
_DEFAULT_APPLE_CLOCKS = (2500, 4000, 1500)


def resolve_sku_clocks(chip_name: str) -> tuple[int, int, int]:
    """Return (E-cluster, P-cluster, GPU) peak MHz for M1-M4 or safe defaults."""
    upper = chip_name.upper()
    for gen in ("M4", "M3", "M2", "M1"):
        if gen in upper:
            return APPLE_SILICON_CLOCKS[gen]
    return _DEFAULT_APPLE_CLOCKS


def _detect_apple_chip() -> str:
    try:
        out = subprocess.check_output(
            ["sysctl", "-n", "machdep.cpu.brand_string"],
            text=True,
            timeout=1.0,
        ).strip()
        if out:
            return out
    except Exception:
        pass
    return "Apple Silicon"


def _scaled_pct(freq_mhz: int, active_ratio: float, peak_mhz: int) -> float:
    active = max(0.0, min(1.0, active_ratio))
    effective_peak = max(peak_mhz, freq_mhz, 1)
    return round(max(0.0, min(100.0, (freq_mhz / effective_peak) * active * 100.0)), 1)


def _clamp_temp(val: Any) -> float | None:
    if val is None:
        return None
    return round(max(0.0, min(130.0, float(val))), 1)


def parse_macmon_payload(
    raw: dict[str, Any], clocks: tuple[int, int, int]
) -> ProbeSample:
    """Convert one `macmon pipe` JSON payload into normalized ProbeSample nodes."""
    e_peak, p_peak, g_peak = clocks

    e_freq, e_active = raw.get("ecpu_usage", [0, 0.0])
    p_freq, p_active = raw.get("pcpu_usage", [0, 0.0])
    g_freq, g_active = raw.get("gpu_usage", [0, 0.0])

    e_util = _scaled_pct(int(e_freq), float(e_active), e_peak)
    p_util = _scaled_pct(int(p_freq), float(p_active), p_peak)
    g_util = _scaled_pct(int(g_freq), float(g_active), g_peak)

    cpu_power = max(0.0, float(raw.get("cpu_power", 0.0)))
    gpu_power = max(0.0, float(raw.get("gpu_power", 0.0)))
    ane_power = max(0.0, float(raw.get("ane_power", 0.0)))
    ram_power = max(0.0, float(raw.get("ram_power", 0.0)))
    sys_power = raw.get("sys_power")
    sys_power_f = max(0.0, float(sys_power)) if sys_power is not None else None

    temp = raw.get("temp") or {}
    cpu_temp = _clamp_temp(temp.get("cpu_temp_avg"))
    gpu_temp = _clamp_temp(temp.get("gpu_temp_avg"))

    mem = raw.get("memory") or {}
    ram_used_gb = round(max(0.0, float(mem.get("ram_usage", 0.0))) / (1024**3), 2)
    ram_total_gb = round(max(1.0, float(mem.get("ram_total", 1024**3))) / (1024**3), 2)
    swap_used_gb = round(max(0.0, float(mem.get("swap_usage", 0.0))) / (1024**3), 2)
    mem_pct = round(min(100.0, (ram_used_gb / ram_total_gb) * 100.0), 1)

    ane_pct = round(min(100.0, (ane_power / 8.0) * 100.0), 1)
    throttle = bool(cpu_temp is not None and cpu_temp >= 95.0)
    fan_rpm = raw.get("fan_rpm")

    return ProbeSample(
        nodes={
            "cpu.e_cluster": NodeMetrics(
                utilization_pct=e_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(e_active) * 100.0)), 1),
                freq_mhz=max(0, int(e_freq)),
                power_watts=round(cpu_power * 0.25, 2),
                temp_c=cpu_temp,
                tier=classify_tier(e_util),
            ),
            "cpu.p_cluster": NodeMetrics(
                utilization_pct=p_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(p_active) * 100.0)), 1),
                freq_mhz=max(0, int(p_freq)),
                power_watts=round(cpu_power * 0.75, 2),
                temp_c=cpu_temp,
                tier=classify_tier(p_util),
            ),
            "gpu.0": NodeMetrics(
                utilization_pct=g_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(g_active) * 100.0)), 1),
                freq_mhz=max(0, int(g_freq)),
                power_watts=round(gpu_power, 2),
                temp_c=gpu_temp,
                tier=classify_tier(g_util),
            ),
            "npu.0": NodeMetrics(
                utilization_pct=ane_pct,
                power_watts=round(ane_power, 2),
                tier=classify_tier(ane_pct),
            ),
            "mem.uma": NodeMetrics(
                utilization_pct=mem_pct,
                used_gb=ram_used_gb,
                total_gb=ram_total_gb,
                swap_used_gb=swap_used_gb,
                power_watts=round(ram_power, 2),
                tier=classify_tier(mem_pct),
            ),
        },
        sys_power_watts=round(sys_power_f, 2) if sys_power_f is not None else None,
        fan_rpm=int(fan_rpm) if fan_rpm is not None and int(fan_rpm) >= 0 else None,
        thermal_throttle=throttle,
    )


class AppleSiliconProbe:
    """SKU-aware Apple Silicon telemetry probe powered by `macmon pipe`."""

    probe_id: str = "apple_silicon"
    probe_api_version: Literal[1] = 1

    def __init__(self, interval_ms: int = 1000, read_timeout_s: float = 5.0) -> None:
        self._interval_ms = interval_ms
        self._read_timeout_s = read_timeout_s
        self._chip = "Apple Silicon"
        self._clocks = _DEFAULT_APPLE_CLOCKS
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[None] | None = None
        self._latest: ProbeSample = ProbeSample()

    def is_supported(self) -> bool:
        return (
            platform.system() == "Darwin"
            and platform.machine().lower() in ("arm64", "aarch64")
            and shutil.which("macmon") is not None
        )

    async def discover(self) -> ProbeDiscoveryResult:
        self._chip = _detect_apple_chip()
        self._clocks = resolve_sku_clocks(self._chip)
        e_peak, p_peak, g_peak = self._clocks
        ram_gb = round(psutil.virtual_memory().total / (1024**3))

        nodes = [
            HardwareNode(
                id="cpu.e_cluster",
                kind="cpu",
                label=f"{self._chip} E-Cluster",
                vendor="apple",
                specs={"peak_mhz": e_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="cpu.p_cluster",
                kind="cpu",
                label=f"{self._chip} P-Cluster",
                vendor="apple",
                specs={"peak_mhz": p_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="gpu.0",
                kind="gpu",
                label=f"{self._chip} GPU",
                vendor="apple",
                specs={"peak_mhz": g_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="npu.0",
                kind="npu",
                label="Apple Neural Engine",
                vendor="apple",
                specs={},
                capabilities=["utilization", "power"],
            ),
            HardwareNode(
                id="mem.uma",
                kind="memory",
                label=f"Unified Memory ({ram_gb} GB)",
                vendor="apple",
                specs={"capacity_gb": ram_gb},
                capabilities=["utilization", "memory", "power"],
            ),
        ]
        return ProbeDiscoveryResult(
            nodes=nodes,
            is_unified_memory=True,
            provides_cpu_mem=True,
        )

    async def start(self) -> None:
        if self._reader_task is not None and not self._reader_task.done():
            return
        self._reader_task = asyncio.create_task(
            self._watch_loop(), name="apple-silicon-macmon"
        )

    async def _watch_loop(self) -> None:
        backoff = 1.0
        while True:
            try:
                self._proc = await asyncio.create_subprocess_exec(
                    "macmon",
                    "pipe",
                    "-i",
                    str(self._interval_ms),
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                assert self._proc.stdout is not None
                backoff = 1.0
                while True:
                    line = await asyncio.wait_for(
                        self._proc.stdout.readline(), timeout=self._read_timeout_s
                    )
                    if not line:
                        break
                    raw = json.loads(line.decode("utf-8", errors="ignore"))
                    self._latest = parse_macmon_payload(raw, self._clocks)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("macmon probe restarting after error: %s", exc)
            finally:
                await self._terminate_proc()
            await asyncio.sleep(backoff)
            backoff = min(15.0, backoff * 2.0)

    async def _terminate_proc(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            self._proc.terminate()
            try:
                await asyncio.wait_for(self._proc.wait(), timeout=1.5)
            except asyncio.TimeoutError:
                self._proc.kill()
        self._proc = None

    async def sample(self) -> ProbeSample:
        return self._latest

    async def stop(self) -> None:
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        await self._terminate_proc()
