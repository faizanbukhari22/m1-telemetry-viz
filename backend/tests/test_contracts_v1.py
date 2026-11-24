from datetime import datetime, timezone
import pytest
from pydantic import ValidationError

from app.contracts_v1 import (
    BusEdge,
    EdgeFlow,
    HardwareNode,
    HostInfo,
    NodeMetrics,
    SCHEMA_VERSION_V1,
    TelemetrySnapshot,
    TopologyManifest,
    WsEnvelope,
)
from app.probes.base import classify_tier


def test_topology_manifest_defaults_schema_version():
    manifest = TopologyManifest(
        host=HostInfo(
            os="Darwin",
            arch="arm64",
            hostname="macbook",
            cpu_model="Apple M1",
            is_unified_memory=True,
        ),
        nodes=[
            HardwareNode(
                id="gpu.0",
                kind="gpu",
                label="Apple M1 GPU",
                vendor="apple",
                specs={"cores": 8, "peak_mhz": 1278},
                capabilities=["utilization", "freq", "power"],
            )
        ],
        edges=[],
    )
    assert manifest.schema_version == SCHEMA_VERSION_V1 == "1.0"
    assert manifest.nodes[0].id == "gpu.0"


def test_telemetry_snapshot_rejects_out_of_range_utilization():
    with pytest.raises(ValidationError):
        NodeMetrics(utilization_pct=150.0, tier="critical")


def test_ws_envelope_serializes_topology_and_snapshot():
    snap = TelemetrySnapshot(
        timestamp=datetime(2026, 11, 24, tzinfo=timezone.utc),
        nodes={"gpu.0": NodeMetrics(utilization_pct=42.5, tier="nominal")},
        edges={
            "edge.gpu0_uma": EdgeFlow(
                activity_pct=42.5, direction="bidirectional", tier="nominal"
            )
        },
    )
    env = WsEnvelope(type="snapshot", payload=snap)
    raw = env.model_dump_json()
    assert '"schema_version":"1.0"' in raw
    assert '"type":"snapshot"' in raw


def test_classify_tier_thresholds():
    assert classify_tier(0.0) == "idle"
    assert classify_tier(4.9) == "idle"
    assert classify_tier(5.0) == "nominal"
    assert classify_tier(64.9) == "nominal"
    assert classify_tier(65.0) == "elevated"
    assert classify_tier(85.0) == "critical"
