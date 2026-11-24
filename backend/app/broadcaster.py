from __future__ import annotations

import asyncio
import logging
import time
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable

from app.collectors.macmon import MacmonCollector
from app.contracts import TelemetryFrame, TrainingStepMetrics

logger = logging.getLogger(__name__)

TRAINING_STEP_TTL_SECONDS = 10.0


class TelemetryBroadcaster:
    """Single-producer fan-out broadcaster with bounded drop-oldest client queues.

    Ensures exactly one `macmon` collector runs regardless of how many WebSocket
    clients connect, prevents slow/backgrounded browser tabs from causing
    unbounded memory growth, and optionally overlays live TrainingStepMetrics
    posted to `/api/training/step` with a 10-second TTL.
    """

    def __init__(
        self,
        collector: MacmonCollector | None = None,
        client_queue_maxsize: int = 2,
        training_ttl_s: float = TRAINING_STEP_TTL_SECONDS,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._collector = collector or MacmonCollector()
        self._client_queue_maxsize = client_queue_maxsize
        self._training_ttl_s = training_ttl_s
        self._clock_fn = clock_fn
        self._subscribers: set[asyncio.Queue[TelemetryFrame]] = set()
        self._producer_task: asyncio.Task[None] | None = None
        self._latest_frame: TelemetryFrame | None = None
        self._frame_count: int = 0
        self._training_step: TrainingStepMetrics | None = None
        self._training_step_at: float | None = None

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    @property
    def frame_count(self) -> int:
        return self._frame_count

    @property
    def latest_frame(self) -> TelemetryFrame | None:
        return self._latest_frame

    @property
    def collector_pid(self) -> int | None:
        return self._collector.pid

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
        if self._producer_task is not None and not self._producer_task.done():
            return
        self._producer_task = asyncio.create_task(
            self._run_producer(), name="macmon-broadcaster-producer"
        )

    async def stop(self) -> None:
        if self._producer_task is not None:
            self._producer_task.cancel()
            try:
                await self._producer_task
            except asyncio.CancelledError:
                pass
            self._producer_task = None
        await self._collector.stop()

    def publish(self, frame: TelemetryFrame) -> None:
        active_step = self.get_active_training_step()
        if active_step is not None and frame.training_step is None:
            frame = frame.model_copy(update={"training_step": active_step})

        self._latest_frame = frame
        self._frame_count += 1
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(frame)
            except asyncio.QueueFull:
                pass

    async def _run_producer(self) -> None:
        try:
            async for frame in self._collector.stream():
                self.publish(frame)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Telemetry producer loop terminated unexpectedly: %s", exc)

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[TelemetryFrame]]:
        queue: asyncio.Queue[TelemetryFrame] = asyncio.Queue(
            maxsize=self._client_queue_maxsize
        )
        if self._latest_frame is not None:
            queue.put_nowait(self._latest_frame)
        self._subscribers.add(queue)
        try:
            yield queue
        finally:
            self._subscribers.discard(queue)
