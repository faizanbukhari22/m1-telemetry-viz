from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.broadcaster import TRAINING_STEP_TTL_SECONDS, TelemetryBroadcaster
from app.contracts import TrainingStepMetrics

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class TrainingStepPayload(BaseModel):
    run_name: str = Field(min_length=1, max_length=120)
    step: int = Field(ge=0)
    data_load_ms: float = Field(ge=0.0)
    forward_backward_ms: float = Field(ge=0.0)
    optimizer_sync_ms: float = Field(ge=0.0)
    tokens_per_sec: float | None = Field(default=None, ge=0.0)
    loss: float | None = Field(default=None)


def create_app(broadcaster: TelemetryBroadcaster | None = None) -> FastAPI:
    hub = broadcaster or TelemetryBroadcaster()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.broadcaster = hub
        await hub.start()
        logger.info("M1 Telemetry backend started")
        try:
            yield
        finally:
            await hub.stop()
            logger.info("M1 Telemetry backend stopped")

    app = FastAPI(
        title="Apple M1 Hardware Telemetry Visualizer",
        version="0.2.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8765",
            "http://127.0.0.1:8765",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    async def health() -> dict[str, object]:
        latest = hub.latest_frame
        return {
            "status": "ok",
            "collector_pid": hub.collector_pid,
            "subscribers": hub.subscriber_count,
            "frames_emitted": hub.frame_count,
            "training_hook_active": hub.get_active_training_step() is not None,
            "last_timestamp": latest.timestamp.isoformat() if latest else None,
        }

    @app.post("/api/training/step")
    async def ingest_training_step(payload: TrainingStepPayload) -> dict[str, object]:
        metrics = TrainingStepMetrics(
            run_name=payload.run_name,
            step=payload.step,
            data_load_ms=round(payload.data_load_ms, 2),
            forward_backward_ms=round(payload.forward_backward_ms, 2),
            optimizer_sync_ms=round(payload.optimizer_sync_ms, 2),
            tokens_per_sec=(
                round(payload.tokens_per_sec, 2)
                if payload.tokens_per_sec is not None
                else None
            ),
            loss=round(payload.loss, 4) if payload.loss is not None else None,
            updated_at=datetime.now(timezone.utc),
        )
        hub.set_training_step(metrics)
        return {"status": "ok", "ttl_seconds": TRAINING_STEP_TTL_SECONDS}

    @app.websocket("/ws/telemetry")
    async def telemetry_ws(websocket: WebSocket) -> None:
        await websocket.accept()
        try:
            async with hub.subscribe() as queue:
                while True:
                    frame = await queue.get()
                    await websocket.send_text(frame.model_dump_json())
        except WebSocketDisconnect:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("WebSocket closed with error: %s", exc)

    if FRONTEND_DIST.is_dir():
        app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="static")

    return app


app = create_app()
