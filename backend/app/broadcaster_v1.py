from __future__ import annotations

import asyncio
import logging
import time
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable

from app.contracts import TrainingStepMetrics
from app.contracts_v1 import TelemetrySnapshot, TopologyManifest
from app.orchestrator import DiscoveryOrchestrator

logger = logging.getLogger(__name__)

TRAINING_STEP_TTL_SECONDS = 10.0


class UniversalBroadcaster:
    """Single-producer fan-out broadcaster for v1 TopologyManifest + TelemetrySnapshot."""

    def __init__(
        self,
        orchestrator: DiscoveryOrchestrator | None = None,
        interval_s: float = 1.0,
        client_queue_maxsize: int = 2,
        training_ttl_s: float = TRAINING_STEP_TTL_SECONDS,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._orchestrator = orchestrator or DiscoveryOrchestrator()
        self._interval_s = interval_s
        self._client_queue_maxsize = client_queue_maxsize
        self._training_ttl_s = training_ttl_s
        self._clock_fn = clock_fn

        self._subscribers: set[asyncio.Queue[TelemetrySnapshot]] = set()
        self._producer_task: asyncio.Task[None] | None = None
        self._manifest: TopologyManifest | None = None
        self._latest_snapshot: TelemetrySnapshot | None = None
        self._frame_count = 0
        self._training_step: TrainingStepMetrics | None = None
        self._training_step_at: float | None = None

    @property
    def manifest(self) -> TopologyManifest | None:
        return self._manifest

    @property
    def active_probe_ids(self) -> list[str]:
        return self._orchestrator.active_probe_ids

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    @property
    def frame_count(self) -> int:
        return self._frame_count

    @property
    def latest_snapshot(self) -> TelemetrySnapshot | None:
        return self._latest_snapshot

    def set_training_step(self, metrics: TrainingStepMetrics) -> None:
        self._training_step = metrics
        self._training_step_at = self._clock_fn()

    def get_active_training_step(self) -> TrainingStepMetrics | None:
        if self._training_step is None or self._training_step_at is None:
            return None
        if (self._clock_fn() - self._training_step_at) > self._training_ttl_s:
            self._training_step = None
            self._training_step_at = None
            return None
        return self._training_step

    async def start(self) -> None:
        self._manifest = await self._orchestrator.discover()
        await self._orchestrator.start()
        if self._producer_task is None or self._producer_task.done():
            self._producer_task = asyncio.create_task(
                self._run_loop(), name="universal-telemetry-producer"
            )

    async def stop(self) -> None:
        if self._producer_task is not None:
            self._producer_task.cancel()
            try:
                await self._producer_task
            except asyncio.CancelledError:
                pass
            self._producer_task = None
        await self._orchestrator.stop()

    def publish(self, snap: TelemetrySnapshot) -> None:
        active_step = self.get_active_training_step()
        if active_step is not None and snap.training_step is None:
            snap = snap.model_copy(update={"training_step": active_step})

        self._latest_snapshot = snap
        self._frame_count += 1
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(snap)
            except asyncio.QueueFull:
                pass

    async def _run_loop(self) -> None:
        backoff = max(0.05, self._interval_s)
        while True:
            t0 = self._clock_fn()
            try:
                snap = await self._orchestrator.sample_once()
                self.publish(snap)
                backoff = max(0.05, self._interval_s)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Universal producer loop error: %s", exc)
                await asyncio.sleep(backoff)
                backoff = min(15.0, backoff * 2.0)
                continue
            elapsed = self._clock_fn() - t0
            await asyncio.sleep(max(0.05, self._interval_s - elapsed))

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[TelemetrySnapshot]]:
        queue: asyncio.Queue[TelemetrySnapshot] = asyncio.Queue(
            maxsize=self._client_queue_maxsize
        )
        self._subscribers.add(queue)
        if self._latest_snapshot is not None:
            queue.put_nowait(self._latest_snapshot)
        try:
            yield queue
        finally:
            self._subscribers.discard(queue)
