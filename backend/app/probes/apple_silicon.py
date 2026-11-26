from __future__ import annotations

import asyncio
import json
import logging
import math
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


def resolve_macmon_binary() -> str | None:
    """Locate the `macmon` binary, checking PATH and standard Homebrew locations."""
    found = shutil.which("macmon")
    if found:
        return found
    for candidate in ("/opt/homebrew/bin/macmon", "/usr/local/bin/macmon"):
        resolved = shutil.which(candidate)
        if resolved:
            return resolved
    return None


def _safe_float(val: Any, default: float | None = None) -> float | None:
    if val is None or isinstance(val, bool):
        return default
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    return num if math.isfinite(num) else default


def _safe_int(val: Any, default: int | None = None) -> int | None:
    num = _safe_float(val)
    if num is None:
        return default
    return int(round(num))


def _ratio_to_pct(ratio: float | None) -> float | None:
    if ratio is None:
        return None
    return round(max(0.0, min(100.0, ratio * 100.0)), 1)


def _scaled_pct(freq_mhz: int, active_ratio: float, peak_mhz: int) -> float:
    active = max(0.0, min(1.0, active_ratio))
    effective_peak = max(peak_mhz, freq_mhz, 1)
    return round(max(0.0, min(100.0, (freq_mhz / effective_peak) * active * 100.0)), 1)


def _clamp_temp(val: Any) -> float | None:
    num = _safe_float(val)
    if num is None:
        return None
    return round(max(0.0, min(130.0, num)), 1)


def _extract_cluster(
    raw: dict[str, Any], prefix: str, peak_mhz: int
) -> tuple[int, float, float | None]:
    usage = raw.get(f"{prefix}_usage")
    freq: int | None = None
    scaled_ratio: float | None = None
    if isinstance(usage, (list, tuple)):
        if len(usage) >= 1:
            freq = _safe_int(usage[0])
        if len(usage) >= 2:
            scaled_ratio = _safe_float(usage[1])

    if freq is None:
        freq = _safe_int(raw.get(f"{prefix}_freq_mhz"), 0) or 0
    freq = max(0, freq)

    active_ratio = _safe_float(raw.get(f"{prefix}_active_ratio"))
    active_pct = _ratio_to_pct(active_ratio)

    if scaled_ratio is not None:
        util_pct = _ratio_to_pct(scaled_ratio) or 0.0
    elif active_ratio is not None:
        util_pct = _scaled_pct(freq, active_ratio, peak_mhz)
    else:
        util_pct = 0.0

    return freq, util_pct, active_pct


def parse_macmon_payload(
    raw: dict[str, Any], clocks: tuple[int, int, int]
) -> ProbeSample:
    """Convert one `macmon pipe` JSON payload into normalized ProbeSample nodes."""
    e_peak, p_peak, g_peak = clocks

    e_freq, e_util, e_active = _extract_cluster(raw, "ecpu", e_peak)
    p_freq, p_util, p_active = _extract_cluster(raw, "pcpu", p_peak)
    g_freq, g_util, g_active = _extract_cluster(raw, "gpu", g_peak)

    cpu_power = max(0.0, _safe_float(raw.get("cpu_power"), 0.0) or 0.0)
    gpu_power = max(0.0, _safe_float(raw.get("gpu_power"), 0.0) or 0.0)
    ane_power = max(0.0, _safe_float(raw.get("ane_power"), 0.0) or 0.0)
    ram_power = max(0.0, _safe_float(raw.get("ram_power"), 0.0) or 0.0)

    sys_power_raw = raw.get("sys_power")
    if sys_power_raw is None:
        sys_power_raw = raw.get("all_power")
    if sys_power_raw is None:
        sys_power_raw = raw.get("chip_power")
    sys_power_f = _safe_float(sys_power_raw)
    if sys_power_f is not None:
        sys_power_f = max(0.0, sys_power_f)

    temp_raw = raw.get("temp")
    temp = temp_raw if isinstance(temp_raw, dict) else {}
    cpu_temp = _clamp_temp(temp.get("cpu_temp_avg"))
    gpu_temp = _clamp_temp(temp.get("gpu_temp_avg"))

    mem_raw = raw.get("memory")
    mem = mem_raw if isinstance(mem_raw, dict) else {}
    ram_usage_b = max(0.0, _safe_float(mem.get("ram_usage"), 0.0) or 0.0)
    ram_total_raw = _safe_float(mem.get("ram_total"))
    ram_total_b = (
        ram_total_raw
        if ram_total_raw is not None and ram_total_raw > 0.0
        else float(1024**3)
    )
    swap_usage_b = max(0.0, _safe_float(mem.get("swap_usage"), 0.0) or 0.0)

    ram_used_gb = round(ram_usage_b / (1024**3), 2)
    ram_total_gb = round(max(1.0, ram_total_b) / (1024**3), 2)
    swap_used_gb = round(swap_usage_b / (1024**3), 2)
    mem_pct = round(
        min(100.0, max(0.0, (ram_usage_b / max(1.0, ram_total_b)) * 100.0)), 1
    )

    ane_pct = round(min(100.0, (ane_power / 8.0) * 100.0), 1)
    throttle = bool(cpu_temp is not None and cpu_temp >= 95.0)

    fan_rpm = _safe_int(raw.get("fan_rpm"))
    if fan_rpm is not None and fan_rpm < 0:
        fan_rpm = None
    if fan_rpm is None:
        fans = raw.get("fans")
        if isinstance(fans, list):
            for entry in fans:
                if isinstance(entry, dict):
                    rpm = _safe_int(entry.get("rpm"))
                    if rpm is not None and rpm >= 0:
                        fan_rpm = rpm
                        break

    return ProbeSample(
        nodes={
            "cpu.e_cluster": NodeMetrics(
                utilization_pct=e_util,
                active_utilization_pct=e_active,
                freq_mhz=e_freq,
                power_watts=round(cpu_power * 0.25, 2),
                temp_c=cpu_temp,
                tier=classify_tier(e_util),
            ),
            "cpu.p_cluster": NodeMetrics(
                utilization_pct=p_util,
                active_utilization_pct=p_active,
                freq_mhz=p_freq,
                power_watts=round(cpu_power * 0.75, 2),
                temp_c=cpu_temp,
                tier=classify_tier(p_util),
            ),
            "gpu.0": NodeMetrics(
                utilization_pct=g_util,
                active_utilization_pct=g_active,
                freq_mhz=g_freq,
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
        fan_rpm=fan_rpm,
        thermal_throttle=throttle,
    )


class AppleSiliconProbe:
    """SKU-aware Apple Silicon telemetry probe powered by `macmon pipe`."""

    probe_id: str = "apple_silicon"
    probe_api_version: Literal[1] = 1

    def __init__(
        self,
        interval_ms: int = 1000,
        read_timeout_s: float = 5.0,
        restart_backoff_s: float = 1.0,
    ) -> None:
        self._interval_ms = interval_ms
        self._read_timeout_s = read_timeout_s
        self._restart_backoff_s = restart_backoff_s
        self._chip = "Apple Silicon"
        self._clocks = _DEFAULT_APPLE_CLOCKS
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[None] | None = None
        self._latest: ProbeSample = ProbeSample()

    @staticmethod
    def resolve_macmon_binary() -> str | None:
        return resolve_macmon_binary()

    def is_supported(self) -> bool:
        return (
            platform.system() == "Darwin"
            and platform.machine().lower() in ("arm64", "aarch64")
            and self.resolve_macmon_binary() is not None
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
        backoff = self._restart_backoff_s
        while True:
            try:
                binary = self.resolve_macmon_binary() or "macmon"
                self._proc = await asyncio.create_subprocess_exec(
                    binary,
                    "pipe",
                    "-i",
                    str(self._interval_ms),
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
                    try:
                        raw = json.loads(text)
                    except json.JSONDecodeError:
                        logger.debug("Skipping malformed macmon line")
                        continue
                    if isinstance(raw, dict):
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
