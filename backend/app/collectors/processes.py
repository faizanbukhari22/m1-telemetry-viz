from __future__ import annotations

import time
from typing import Callable, Iterable

import psutil

from app.contracts import ProcessSummary

BYTES_PER_MB = 1024.0 * 1024.0


class ProcessSampler:
    """Lightweight cached sampler for top active processes by CPU / Memory.

    Refreshes at most once every `refresh_interval_s` (default 3.0s) so
    observer-effect CPU overhead stays well under 0.3%.
    """

    def __init__(
        self,
        limit: int = 5,
        refresh_interval_s: float = 3.0,
        iter_fn: Callable[[list[str]], Iterable[object]] = psutil.process_iter,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._limit = limit
        self._refresh_interval_s = refresh_interval_s
        self._iter_fn = iter_fn
        self._clock_fn = clock_fn
        self._last_sample_at: float | None = None
        self._cached: list[ProcessSummary] = []

    def sample(self) -> list[ProcessSummary]:
        now = self._clock_fn()
        if (
            self._last_sample_at is not None
            and (now - self._last_sample_at) < self._refresh_interval_s
        ):
            return self._cached

        items: list[ProcessSummary] = []
        try:
            for proc in self._iter_fn(["pid", "name", "cpu_percent", "memory_info"]):
                info = getattr(proc, "info", None)
                if not isinstance(info, dict):
                    continue
                pid = int(info.get("pid") or 0)
                name = str(info.get("name") or "unknown")
                cpu = max(0.0, float(info.get("cpu_percent") or 0.0))
                mem_info = info.get("memory_info")
                rss_bytes = int(getattr(mem_info, "rss", 0) or 0)
                mem_mb = round(max(0.0, rss_bytes / BYTES_PER_MB), 1)
                items.append(
                    ProcessSummary(
                        pid=pid,
                        name=name,
                        cpu_pct=round(cpu, 1),
                        memory_mb=mem_mb,
                    )
                )
        except Exception:
            return self._cached

        items.sort(key=lambda p: (p.cpu_pct, p.memory_mb), reverse=True)
        self._cached = items[: self._limit]
        self._last_sample_at = now
        return self._cached
