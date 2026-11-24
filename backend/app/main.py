from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.broadcaster import TelemetryBroadcaster

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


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
        version="0.1.0",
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
            "last_timestamp": latest.timestamp.isoformat() if latest else None,
        }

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
