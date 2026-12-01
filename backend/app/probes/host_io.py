from __future__ import annotations

import re
import time
from typing import Callable, Literal

import psutil

from app.collectors.processes import ProcessSampler
from app.contracts import ProcessSummary
from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

_MB = 1_000_000.0
_SLUG_RE = re.compile(r"[^a-zA-Z0-9_-]+")
_SKIP_NET_PREFIXES = ("lo", "utun", "awdl", "llw", "anpi", "bridge", "docker", "veth")


def _slug(name: str) -> str:
    return _SLUG_RE.sub("_", name).strip("_").lower() or "dev0"


class HostIoProbe:
    """Universal disk, network, and cached top-process probe with monotonic delta clamping."""

    probe_id: str = "host_io"
    probe_api_version: Literal[1] = 1

    def __init__(
        self,
        max_disks: int = 2,
        max_nics: int = 2,
        clock_fn: Callable[[], float] = time.monotonic,
        process_sampler: Callable[[], list[ProcessSummary]] | None = None,
        process_ttl_s: float = 3.0,
    ) -> None:
        self._max_disks = max_disks
        self._max_nics = max_nics
        self._clock_fn = clock_fn
        self._process_sampler = (
            process_sampler
            if process_sampler is not None
            else ProcessSampler(clock_fn=clock_fn, refresh_interval_s=process_ttl_s).sample
        )
        self._process_ttl_s = process_ttl_s

        self._disk_names: list[str] = []
        self._nic_names: list[str] = []
        self._prev_time: float | None = None
        self._prev_disks: dict[str, tuple[int, int]] = {}
        self._prev_nics: dict[str, tuple[int, int]] = {}
        self._last_proc_at: float | None = None
        self._cached_procs: list[ProcessSummary] = []

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        nodes: list[HardwareNode] = []
        self._prev_time = self._clock_fn()

        disks = psutil.disk_io_counters(perdisk=True) or {}
        sorted_disks = sorted(
            disks.items(),
            key=lambda kv: kv[1].read_bytes + kv[1].write_bytes,
            reverse=True,
        )[: self._max_disks]
        self._disk_names = [name for name, _ in sorted_disks]
        for name, counters in sorted_disks:
            self._prev_disks[name] = (counters.read_bytes, counters.write_bytes)
            nodes.append(
                HardwareNode(
                    id=f"storage.{_slug(name)}",
                    kind="storage",
                    label=f"Storage ({name})",
                    vendor="generic",
                    specs={"device": name},
                    capabilities=["io"],
                )
            )

        nics = psutil.net_io_counters(pernic=True) or {}
        filtered_nics = [
            (name, c)
            for name, c in nics.items()
            if not name.lower().startswith(_SKIP_NET_PREFIXES)
        ]
        if not filtered_nics:
            filtered_nics = list(nics.items())
        sorted_nics = sorted(
            filtered_nics,
            key=lambda kv: kv[1].bytes_recv + kv[1].bytes_sent,
            reverse=True,
        )[: self._max_nics]
        self._nic_names = [name for name, _ in sorted_nics]
        for name, counters in sorted_nics:
            self._prev_nics[name] = (counters.bytes_recv, counters.bytes_sent)
            nodes.append(
                HardwareNode(
                    id=f"net.{_slug(name)}",
                    kind="network",
                    label=f"Network ({name})",
                    vendor="generic",
                    specs={"interface": name},
                    capabilities=["io"],
                )
            )

        return ProbeDiscoveryResult(nodes=nodes)

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        now = self._clock_fn()
        dt = max(0.05, now - self._prev_time) if self._prev_time is not None else 1.0
        self._prev_time = now

        metrics: dict[str, NodeMetrics] = {}

        disks = psutil.disk_io_counters(perdisk=True) or {}
        for name in self._disk_names:
            c = disks.get(name)
            if c is None:
                continue
            prev_r, prev_w = self._prev_disks.get(name, (c.read_bytes, c.write_bytes))
            self._prev_disks[name] = (c.read_bytes, c.write_bytes)
            read_mb = max(0.0, (c.read_bytes - prev_r) / _MB / dt)
            write_mb = max(0.0, (c.write_bytes - prev_w) / _MB / dt)
            pct = min(100.0, ((read_mb + write_mb) / 500.0) * 100.0)
            metrics[f"storage.{_slug(name)}"] = NodeMetrics(
                read_mb_s=round(read_mb, 2),
                write_mb_s=round(write_mb, 2),
                tier=classify_tier(pct),
            )

        nics = psutil.net_io_counters(pernic=True) or {}
        for name in self._nic_names:
            c = nics.get(name)
            if c is None:
                continue
            prev_r, prev_w = self._prev_nics.get(name, (c.bytes_recv, c.bytes_sent))
            self._prev_nics[name] = (c.bytes_recv, c.bytes_sent)
            rx_mb = max(0.0, (c.bytes_recv - prev_r) / _MB / dt)
            tx_mb = max(0.0, (c.bytes_sent - prev_w) / _MB / dt)
            pct = min(100.0, ((rx_mb + tx_mb) / 100.0) * 100.0)
            metrics[f"net.{_slug(name)}"] = NodeMetrics(
                read_mb_s=round(rx_mb, 2),
                write_mb_s=round(tx_mb, 2),
                tier=classify_tier(pct),
            )

        if self._last_proc_at is None or (now - self._last_proc_at) >= self._process_ttl_s:
            self._cached_procs = self._process_sampler()
            self._last_proc_at = now

        return ProbeSample(nodes=metrics, top_processes=self._cached_procs)

    async def stop(self) -> None:
        return None
