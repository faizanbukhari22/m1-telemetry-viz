from __future__ import annotations

import asyncio
import logging
import shutil
from datetime import datetime, timezone
from typing import AsyncIterator, Callable

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.collectors.host_io import HostIoSampler
from app.collectors.processes import ProcessSampler
from app.contracts import ComputeBlock, MemoryState, TelemetryFrame
from app.thresholds import classify_ane, classify_compute, classify_memory

logger = logging.getLogger(__name__)

BYTES_PER_GB = 1024.0**3
READ_TIMEOUT_SECONDS = 5.0
RESTART_BACKOFF_SECONDS = 1.0

# Apple M1 sustained peak clock baselines for thermal throttle detection (18% drop threshold)
M1_P_CLUSTER_THROTTLE_MHZ = 2627  # 82% of 3204 MHz
M1_GPU_THROTTLE_MHZ = 1048        # 82% of 1278 MHz


class RawMacmonMemory(BaseModel):
    model_config = ConfigDict(extra="ignore")

    ram_total: int = Field(default=17_179_869_184, gt=0)
    ram_usage: int = Field(default=0, ge=0)
    swap_usage: int = Field(default=0, ge=0)
    pressure_percent: float | None = Field(default=None)


class RawMacmonTemp(BaseModel):
    model_config = ConfigDict(extra="ignore")

    cpu_temp_avg: float | None = Field(default=None)
    gpu_temp_avg: float | None = Field(default=None)


class RawMacmonFan(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str | None = Field(default=None)
    rpm: float | None = Field(default=None)


class RawMacmonSample(BaseModel):
    """Permissive raw schema for `macmon pipe` NDJSON output (`extra="ignore"`)."""

    model_config = ConfigDict(extra="ignore")

    timestamp: datetime | None = Field(default=None)
    all_power: float = Field(default=0.0)
    chip_power: float | None = Field(default=None)
    sys_power: float | None = Field(default=None)
    cpu_power: float = Field(default=0.0)
    gpu_power: float = Field(default=0.0)
    ane_power: float = Field(default=0.0)
    ram_power: float = Field(default=0.0)

    gpu_mem_alloc: int | None = Field(default=None)
    gpu_mem_in_use: int | None = Field(default=None)
    fans: list[RawMacmonFan] = Field(default_factory=list)

    ecpu_usage: tuple[float, float] | None = Field(default=None)
    pcpu_usage: tuple[float, float] | None = Field(default=None)
    gpu_usage: tuple[float, float] | None = Field(default=None)

    ecpu_freq_mhz: int | None = Field(default=None)
    ecpu_active_ratio: float | None = Field(default=None)
    pcpu_freq_mhz: int | None = Field(default=None)
    pcpu_active_ratio: float | None = Field(default=None)
    gpu_freq_mhz: int | None = Field(default=None)
    gpu_active_ratio: float | None = Field(default=None)

    memory: RawMacmonMemory = Field(default_factory=RawMacmonMemory)
    temp: RawMacmonTemp = Field(default_factory=RawMacmonTemp)


def _clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def _sanitize_temp(temp_c: float | None) -> float | None:
    if temp_c is None:
        return None
    if temp_c < 0.0 or temp_c > 120.0:
        return None
    return round(temp_c, 1)


def _ratio_to_pct(raw_ratio: float | None) -> float | None:
    if raw_ratio is None:
        return None
    util_pct = raw_ratio * 100.0 if raw_ratio <= 1.0 else raw_ratio
    return round(_clamp(util_pct, 0.0, 100.0), 1)


def _extract_cluster(
    usage_pair: tuple[float, float] | None,
    freq_fallback: int | None,
    ratio_fallback: float | None,
) -> tuple[int, float, float | None]:
    active_pct = _ratio_to_pct(ratio_fallback)
    if usage_pair is not None:
        freq_mhz = max(0, int(round(usage_pair[0])))
        scaled_pct = _ratio_to_pct(usage_pair[1]) or 0.0
        return freq_mhz, scaled_pct, active_pct if active_pct is not None else scaled_pct
    freq_mhz = max(0, int(freq_fallback or 0))
    scaled_pct = active_pct or 0.0
    return freq_mhz, scaled_pct, active_pct if active_pct is not None else scaled_pct


def detect_thermal_throttle(
    p_util: float, p_freq_mhz: int, gpu_util: float, gpu_freq_mhz: int
) -> bool:
    """Flag throttling when a heavily saturated block drops >=18% below M1 peak clock."""
    p_throttled = p_util >= 85.0 and 0 < p_freq_mhz <= M1_P_CLUSTER_THROTTLE_MHZ
    gpu_throttled = gpu_util >= 85.0 and 0 < gpu_freq_mhz <= M1_GPU_THROTTLE_MHZ
    return p_throttled or gpu_throttled


def parse_macmon_line(
    line: str,
    io_sampler: HostIoSampler,
    process_sampler: ProcessSampler | None = None,
) -> TelemetryFrame | None:
    """Parse a single NDJSON line from `macmon pipe` into a frozen TelemetryFrame.

    Returns None if the line is blank, malformed JSON, or fails validation.
    """
    stripped = line.strip()
    if not stripped or not stripped.startswith("{"):
        return None

    try:
        raw = RawMacmonSample.model_validate_json(stripped)
    except ValidationError as exc:
        logger.debug("Skipping malformed macmon line: %s", exc)
        return None

    e_freq, e_util, e_active = _extract_cluster(
        raw.ecpu_usage, raw.ecpu_freq_mhz, raw.ecpu_active_ratio
    )
    p_freq, p_util, p_active = _extract_cluster(
        raw.pcpu_usage, raw.pcpu_freq_mhz, raw.pcpu_active_ratio
    )
    gpu_freq, gpu_util, gpu_active = _extract_cluster(
        raw.gpu_usage, raw.gpu_freq_mhz, raw.gpu_active_ratio
    )

    # Apportion combined cpu_power between E-cluster and P-cluster by work proxy (util * freq).
    cpu_power = max(0.0, raw.cpu_power)
    e_weight = e_util * max(e_freq, 1)
    p_weight = p_util * max(p_freq, 1) * 2.5  # P-cores draw ~2.5x power per MHz-util
    total_weight = e_weight + p_weight
    if total_weight > 0.0:
        e_power = round(cpu_power * (e_weight / total_weight), 2)
        p_power = round(max(0.0, cpu_power - e_power), 2)
    else:
        e_power = round(cpu_power * 0.3, 2)
        p_power = round(max(0.0, cpu_power - e_power), 2)

    gpu_power = round(max(0.0, raw.gpu_power), 2)
    ane_power = round(max(0.0, raw.ane_power), 2)
    ram_power = round(max(0.0, raw.ram_power), 2)
    soc_power = round(
        max(0.0, raw.all_power if raw.all_power > 0.0 else (raw.chip_power or 0.0)), 2
    )
    sys_power = (
        round(max(0.0, raw.sys_power), 2) if raw.sys_power is not None else None
    )

    fan_rpm: int | None = None
    if raw.fans and raw.fans[0].rpm is not None:
        fan_rpm = max(0, int(round(raw.fans[0].rpm)))

    cpu_temp = _sanitize_temp(raw.temp.cpu_temp_avg)
    gpu_temp = _sanitize_temp(raw.temp.gpu_temp_avg)

    total_gb = round(raw.memory.ram_total / BYTES_PER_GB, 2)
    used_gb = round(min(raw.memory.ram_usage, raw.memory.ram_total) / BYTES_PER_GB, 2)
    swap_used_gb = round(max(0, raw.memory.swap_usage) / BYTES_PER_GB, 2)
    gpu_alloc_gb = round(max(0, raw.gpu_mem_alloc or 0) / BYTES_PER_GB, 2)
    gpu_in_use_gb = round(max(0, raw.gpu_mem_in_use or 0) / BYTES_PER_GB, 2)

    if raw.memory.pressure_percent is not None:
        pressure_pct = round(_clamp(raw.memory.pressure_percent, 0.0, 100.0), 1)
    else:
        pressure_pct = round(_clamp((used_gb / total_gb) * 100.0, 0.0, 100.0), 1)

    io_snapshot = io_sampler.sample()
    top_processes = process_sampler.sample() if process_sampler is not None else []

    return TelemetryFrame(
        timestamp=raw.timestamp or datetime.now(timezone.utc),
        soc_power_watts=soc_power,
        sys_power_watts=sys_power,
        fan_rpm=fan_rpm,
        thermal_throttle=detect_thermal_throttle(
            p_active or p_util, p_freq, gpu_active or gpu_util, gpu_freq
        ),
        e_cluster=ComputeBlock(
            utilization_pct=e_util,
            active_utilization_pct=e_active,
            freq_mhz=e_freq,
            power_watts=e_power,
            temp_c=cpu_temp,
            tier=classify_compute(e_util, cpu_temp),
        ),
        p_cluster=ComputeBlock(
            utilization_pct=p_util,
            active_utilization_pct=p_active,
            freq_mhz=p_freq,
            power_watts=p_power,
            temp_c=cpu_temp,
            tier=classify_compute(p_util, cpu_temp),
        ),
        gpu=ComputeBlock(
            utilization_pct=gpu_util,
            active_utilization_pct=gpu_active,
            freq_mhz=gpu_freq,
            power_watts=gpu_power,
            temp_c=gpu_temp,
            tier=classify_compute(gpu_util, gpu_temp),
        ),
        ane_power_watts=ane_power,
        ane_tier=classify_ane(ane_power),
        memory=MemoryState(
            used_gb=used_gb,
            total_gb=total_gb,
            swap_used_gb=swap_used_gb,
            pressure_pct=pressure_pct,
            power_watts=ram_power,
            gpu_alloc_gb=gpu_alloc_gb,
            gpu_in_use_gb=gpu_in_use_gb,
            tier=classify_memory(pressure_pct, swap_used_gb),
        ),
        ssd=io_snapshot.ssd,
        network=io_snapshot.network,
        top_processes=top_processes,
    )


def resolve_macmon_binary() -> str:
    """Locate the `macmon` binary, checking PATH and standard Homebrew locations."""
    found = shutil.which("macmon")
    if found:
        return found
    for candidate in ("/opt/homebrew/bin/macmon", "/usr/local/bin/macmon"):
        if shutil.which(candidate):
            return candidate
    return "macmon"


async def _terminate_process(proc: asyncio.subprocess.Process) -> None:
    if proc.returncode is not None:
        return
    try:
        proc.terminate()
        await asyncio.wait_for(proc.wait(), timeout=2.0)
    except (ProcessLookupError, asyncio.TimeoutError):
        try:
            proc.kill()
            await proc.wait()
        except ProcessLookupError:
            pass


class MacmonCollector:
    """Async NDJSON stream collector wrapping a single `macmon pipe -i 1000` subprocess.

    Includes a 5-second stdout read timeout watchdog to cleanly terminate and
    respawn on macOS sleep/wake stalls or unexpected EOF.
    """

    def __init__(
        self,
        interval_ms: int = 1000,
        read_timeout_s: float = READ_TIMEOUT_SECONDS,
        restart_backoff_s: float = RESTART_BACKOFF_SECONDS,
        io_sampler: HostIoSampler | None = None,
        process_sampler: ProcessSampler | None = None,
        spawn_fn: Callable[..., asyncio.Future | object] | None = None,
        binary: str | None = None,
    ) -> None:
        self.interval_ms = interval_ms
        self.read_timeout_s = read_timeout_s
        self.restart_backoff_s = restart_backoff_s
        self.io_sampler = io_sampler or HostIoSampler()
        self.process_sampler = process_sampler or ProcessSampler()
        self._spawn_fn = spawn_fn or asyncio.create_subprocess_exec
        self._binary = binary or resolve_macmon_binary()
        self._proc: asyncio.subprocess.Process | None = None
        self._running = False

    @property
    def pid(self) -> int | None:
        if self._proc is not None and self._proc.returncode is None:
            return self._proc.pid
        return None

    async def stop(self) -> None:
        self._running = False
        if self._proc is not None:
            await _terminate_process(self._proc)
            self._proc = None

    async def stream(self) -> AsyncIterator[TelemetryFrame]:
        self._running = True
        try:
            while self._running:
                proc: asyncio.subprocess.Process | None = None
                try:
                    proc = await self._spawn_fn(
                        self._binary,
                        "pipe",
                        "-i",
                        str(self.interval_ms),
                        stdout=asyncio.subprocess.PIPE,
                        stderr=asyncio.subprocess.PIPE,
                    )
                    self._proc = proc
                    assert proc.stdout is not None

                    while self._running:
                        try:
                            raw_bytes = await asyncio.wait_for(
                                proc.stdout.readline(),
                                timeout=self.read_timeout_s,
                            )
                        except asyncio.TimeoutError:
                            logger.warning(
                                "macmon stdout stalled for %.1fs; restarting subprocess",
                                self.read_timeout_s,
                            )
                            break

                        if not raw_bytes:
                            logger.warning("macmon subprocess reached EOF; restarting")
                            break

                        line = raw_bytes.decode("utf-8", errors="replace")
                        frame = parse_macmon_line(
                            line, self.io_sampler, self.process_sampler
                        )
                        if frame is not None:
                            yield frame

                except asyncio.CancelledError:
                    raise
                except FileNotFoundError:
                    logger.error(
                        "macmon binary '%s' not found; install via `brew install macmon`",
                        self._binary,
                    )
                except Exception as exc:
                    logger.exception("macmon collector error: %s", exc)
                finally:
                    if proc is not None:
                        await _terminate_process(proc)
                        if self._proc is proc:
                            self._proc = None

                if self._running:
                    await asyncio.sleep(self.restart_backoff_s)
        finally:
            await self.stop()
