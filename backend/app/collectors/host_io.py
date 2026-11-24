from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Callable

import psutil

from app.contracts import IoBusState
from app.thresholds import classify_network, classify_ssd

BYTES_PER_MB = 1_000_000.0


@dataclass(frozen=True)
class HostIoSnapshot:
    ssd: IoBusState
    network: IoBusState


class HostIoSampler:
    """Monotonic delta sampler for host disk (NVMe SSD) and network I/O.

    Uses time.monotonic() so wall-clock adjustments cannot skew rates, and clamps
    negative byte deltas (e.g., after macOS sleep/wake counter resets) to 0.0.
    """

    def __init__(
        self,
        disk_io_fn: Callable[[], object | None] = psutil.disk_io_counters,
        net_io_fn: Callable[[], object | None] = psutil.net_io_counters,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._disk_io_fn = disk_io_fn
        self._net_io_fn = net_io_fn
        self._clock_fn = clock_fn

        self._prev_time: float | None = None
        self._prev_disk_read: int = 0
        self._prev_disk_write: int = 0
        self._prev_net_recv: int = 0
        self._prev_net_sent: int = 0

    def sample(self) -> HostIoSnapshot:
        now = self._clock_fn()
        disk = self._disk_io_fn()
        net = self._net_io_fn()

        disk_read = int(getattr(disk, "read_bytes", 0)) if disk is not None else 0
        disk_write = int(getattr(disk, "write_bytes", 0)) if disk is not None else 0
        net_recv = int(getattr(net, "bytes_recv", 0)) if net is not None else 0
        net_sent = int(getattr(net, "bytes_sent", 0)) if net is not None else 0

        if self._prev_time is None:
            self._prev_time = now
            self._prev_disk_read = disk_read
            self._prev_disk_write = disk_write
            self._prev_net_recv = net_recv
            self._prev_net_sent = net_sent
            return HostIoSnapshot(
                ssd=IoBusState(read_mb_s=0.0, write_mb_s=0.0, tier="idle"),
                network=IoBusState(read_mb_s=0.0, write_mb_s=0.0, tier="idle"),
            )

        dt = now - self._prev_time
        if dt <= 0.0:
            ssd_read_mb_s = 0.0
            ssd_write_mb_s = 0.0
            net_read_mb_s = 0.0
            net_write_mb_s = 0.0
        else:
            d_disk_read = max(0, disk_read - self._prev_disk_read)
            d_disk_write = max(0, disk_write - self._prev_disk_write)
            d_net_recv = max(0, net_recv - self._prev_net_recv)
            d_net_sent = max(0, net_sent - self._prev_net_sent)

            ssd_read_mb_s = round((d_disk_read / BYTES_PER_MB) / dt, 2)
            ssd_write_mb_s = round((d_disk_write / BYTES_PER_MB) / dt, 2)
            net_read_mb_s = round((d_net_recv / BYTES_PER_MB) / dt, 2)
            net_write_mb_s = round((d_net_sent / BYTES_PER_MB) / dt, 2)

        self._prev_time = now
        self._prev_disk_read = disk_read
        self._prev_disk_write = disk_write
        self._prev_net_recv = net_recv
        self._prev_net_sent = net_sent

        return HostIoSnapshot(
            ssd=IoBusState(
                read_mb_s=ssd_read_mb_s,
                write_mb_s=ssd_write_mb_s,
                tier=classify_ssd(ssd_read_mb_s, ssd_write_mb_s),
            ),
            network=IoBusState(
                read_mb_s=net_read_mb_s,
                write_mb_s=net_write_mb_s,
                tier=classify_network(net_read_mb_s, net_write_mb_s),
            ),
        )
