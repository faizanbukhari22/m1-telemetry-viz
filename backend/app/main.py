from __future__ import annotations

import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.broadcaster_v1 import TRAINING_STEP_TTL_SECONDS, UniversalBroadcaster
from app.contracts import TrainingStepMetrics
from app.contracts_v1 import SCHEMA_VERSION_V1, WsEnvelope

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

BUNDLED_STATIC = Path(__file__).resolve().parent / "static"
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class TrainingStepPayload(BaseModel):
    run_name: str = Field(min_length=1, max_length=120)
    step: int = Field(ge=0)
    data_load_ms: float = Field(ge=0.0)
    forward_backward_ms: float = Field(ge=0.0)
    optimizer_sync_ms: float = Field(ge=0.0)
    tokens_per_sec: float | None = Field(default=None, ge=0.0)
    loss: float | None = Field(default=None)


def create_app(
    broadcaster: UniversalBroadcaster | None = None,
    auth_token: str | None = None,
    require_auth_for_training: bool = False,
) -> FastAPI:
    hub = broadcaster or UniversalBroadcaster()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.broadcaster = hub
        await hub.start()
        logger.info(
            "Silicon Viz backend started (probes=%s)",
            getattr(hub, "active_probe_ids", []),
        )
        try:
            yield
        finally:
            await hub.stop()
            logger.info("Silicon Viz backend stopped")

    app = FastAPI(
        title="Silicon Viz — Universal Hardware Telemetry",
        version="1.0.0",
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

    def _health_payload() -> dict[str, object]:
        latest = getattr(hub, "latest_snapshot", None)
        return {
            "status": "ok",
            "schema_version": SCHEMA_VERSION_V1,
            "active_probes": getattr(hub, "active_probe_ids", []),
            "subscribers": hub.subscriber_count,
            "frames_emitted": hub.frame_count,
            "training_hook_active": hub.get_active_training_step() is not None,
            "last_timestamp": latest.timestamp.isoformat() if latest else None,
        }

    @app.get("/api/v1/health")
    @app.get("/health")
    async def health() -> dict[str, object]:
        return _health_payload()

    @app.get("/api/v1/topology")
    async def get_topology() -> dict[str, object]:
        if hub.manifest is None:
            raise HTTPException(status_code=503, detail="Topology discovery pending")
        return hub.manifest.model_dump(mode="json")

    @app.post("/api/v1/training/step")
    @app.post("/api/training/step")
    async def ingest_training_step(
        payload: TrainingStepPayload,
        authorization: str | None = Header(default=None),
    ) -> dict[str, object]:
        if require_auth_for_training:
            if not auth_token:
                raise HTTPException(
                    status_code=403,
                    detail="Training step hook disabled on non-loopback host without --auth-token",
                )
            expected = f"Bearer {auth_token}"
            if not authorization or not hmac.compare_digest(
                authorization.encode("utf-8"), expected.encode("utf-8")
            ):
                raise HTTPException(status_code=401, detail="Invalid bearer token")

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

    async def _stream_ws(websocket: WebSocket) -> None:
        await websocket.accept()
        try:
            if hub.manifest is not None:
                topo_env = WsEnvelope(type="topology", payload=hub.manifest)
                await websocket.send_text(topo_env.model_dump_json())
            async with hub.subscribe() as queue:
                while True:
                    snap = await queue.get()
                    env = WsEnvelope(type="snapshot", payload=snap)
                    await websocket.send_text(env.model_dump_json())
        except WebSocketDisconnect:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("WebSocket closed with error: %s", exc)

    @app.websocket("/ws/v1/telemetry")
    async def telemetry_ws_v1(websocket: WebSocket) -> None:
        await _stream_ws(websocket)

    @app.websocket("/ws/telemetry")
    async def telemetry_ws_legacy(websocket: WebSocket) -> None:
        await _stream_ws(websocket)

    static_dir = BUNDLED_STATIC if BUNDLED_STATIC.is_dir() else FRONTEND_DIST
    if static_dir.is_dir():
        app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="static")

    return app


app = create_app()
