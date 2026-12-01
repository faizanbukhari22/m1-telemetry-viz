from __future__ import annotations

from typing import Literal

from fastapi.testclient import TestClient

from app.broadcaster_v1 import UniversalBroadcaster
from app.contracts_v1 import HardwareNode, NodeMetrics
from app.main import create_app
from app.orchestrator import DiscoveryOrchestrator
from app.probes.base import ProbeDiscoveryResult, ProbeSample


class _StubProbe:
    probe_id = "stub"
    probe_api_version: Literal[1] = 1

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        return ProbeDiscoveryResult(
            nodes=[HardwareNode(id="cpu.0", kind="cpu", label="Stub CPU")]
        )

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        return ProbeSample(
            nodes={"cpu.0": NodeMetrics(utilization_pct=25.0, tier="nominal")}
        )

    async def stop(self) -> None:
        return None


def _make_hub() -> UniversalBroadcaster:
    return UniversalBroadcaster(
        orchestrator=DiscoveryOrchestrator(probes=[_StubProbe()]),
        interval_s=0.05,
    )


def test_topology_health_and_ws_handshake() -> None:
    app = create_app(broadcaster=_make_hub())
    with TestClient(app) as client:
        topo = client.get("/api/v1/topology")
        assert topo.status_code == 200
        data = topo.json()
        assert data["schema_version"] == "1.0"
        assert data["nodes"][0]["id"] == "cpu.0"

        health = client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["schema_version"] == "1.0"
        assert health.json()["active_probes"] == ["stub"]

        health_alias = client.get("/health")
        assert health_alias.status_code == 200
        assert health_alias.json()["active_probes"] == ["stub"]

        with client.websocket_connect("/ws/v1/telemetry") as ws:
            msg1 = ws.receive_json()
            assert msg1["type"] == "topology"
            assert msg1["payload"]["schema_version"] == "1.0"
            msg2 = ws.receive_json()
            assert msg2["type"] == "snapshot"
            assert msg2["payload"]["schema_version"] == "1.0"
            assert msg2["payload"]["nodes"]["cpu.0"]["utilization_pct"] == 25.0

        with client.websocket_connect("/ws/telemetry") as ws_legacy:
            legacy_msg1 = ws_legacy.receive_json()
            assert legacy_msg1["type"] == "topology"
            legacy_msg2 = ws_legacy.receive_json()
            assert legacy_msg2["type"] == "snapshot"


def test_training_step_requires_bearer_token_when_enabled() -> None:
    app = create_app(
        broadcaster=_make_hub(),
        auth_token="secret-123",
        require_auth_for_training=True,
    )
    payload = {
        "run_name": "demo",
        "step": 1,
        "data_load_ms": 5.0,
        "forward_backward_ms": 20.0,
        "optimizer_sync_ms": 2.0,
    }
    with TestClient(app) as client:
        r_unauth = client.post("/api/v1/training/step", json=payload)
        assert r_unauth.status_code == 401
        r_wrong = client.post(
            "/api/v1/training/step",
            json=payload,
            headers={"Authorization": "Bearer wrong-token"},
        )
        assert r_wrong.status_code == 401
        r_ok = client.post(
            "/api/v1/training/step",
            json=payload,
            headers={"Authorization": "Bearer secret-123"},
        )
        assert r_ok.status_code == 200


def test_training_step_returns_403_when_auth_required_without_token() -> None:
    app = create_app(
        broadcaster=_make_hub(),
        auth_token=None,
        require_auth_for_training=True,
    )
    payload = {
        "run_name": "demo",
        "step": 1,
        "data_load_ms": 5.0,
        "forward_backward_ms": 20.0,
        "optimizer_sync_ms": 2.0,
    }
    with TestClient(app) as client:
        resp = client.post("/api/v1/training/step", json=payload)
        assert resp.status_code == 403


def test_training_step_rejects_non_ascii_authorization_with_401() -> None:
    app = create_app(
        broadcaster=_make_hub(),
        auth_token="secret-123",
        require_auth_for_training=True,
    )
    payload = {
        "run_name": "demo",
        "step": 1,
        "data_load_ms": 5.0,
        "forward_backward_ms": 20.0,
        "optimizer_sync_ms": 2.0,
    }
    with TestClient(app, raise_server_exceptions=False) as client:
        for encoding in ("latin-1", "utf-8"):
            resp = client.post(
                "/api/v1/training/step",
                json=payload,
                headers=[(b"authorization", "Bearer café".encode(encoding))],
            )
            assert resp.status_code == 401
