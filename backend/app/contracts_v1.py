from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.contracts import LoadTier, ProcessSummary, TrainingStepMetrics

SCHEMA_VERSION_V1: Literal["1.0"] = "1.0"

NodeKind = Literal["cpu", "gpu", "npu", "memory", "storage", "network"]
VendorKind = Literal["apple", "nvidia", "amd", "intel", "generic"]
NodeCapability = Literal[
    "utilization",
    "active_utilization",
    "freq",
    "power",
    "temp",
    "memory",
    "io",
]
BusType = Literal["uma", "dram", "pcie", "nvme", "network", "fabric"]
EdgeDirection = Literal["bidirectional", "src_to_dst", "dst_to_src"]


class HostInfo(BaseModel):
    model_config = ConfigDict(frozen=True)

    os: str
    arch: str
    hostname: str
    cpu_model: str
    is_unified_memory: bool = False


class HardwareNode(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(min_length=1)
    kind: NodeKind
    label: str = Field(min_length=1)
    vendor: VendorKind = "generic"
    specs: dict[str, str | int | float] = Field(default_factory=dict)
    capabilities: list[NodeCapability] = Field(default_factory=list)


class BusEdge(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(min_length=1)
    source: str = Field(min_length=1)
    target: str = Field(min_length=1)
    bus_type: BusType
    label: str = Field(min_length=1)


class TopologyManifest(BaseModel):
    model_config = ConfigDict(frozen=True)

    schema_version: Literal["1.0"] = SCHEMA_VERSION_V1
    host: HostInfo
    nodes: list[HardwareNode] = Field(default_factory=list)
    edges: list[BusEdge] = Field(default_factory=list)


class NodeMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    utilization_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    active_utilization_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    freq_mhz: int | None = Field(default=None, ge=0)
    power_watts: float | None = Field(default=None, ge=0.0)
    temp_c: float | None = Field(default=None, ge=0.0, le=130.0)
    used_gb: float | None = Field(default=None, ge=0.0)
    total_gb: float | None = Field(default=None, ge=0.0)
    swap_used_gb: float | None = Field(default=None, ge=0.0)
    read_mb_s: float | None = Field(default=None, ge=0.0)
    write_mb_s: float | None = Field(default=None, ge=0.0)
    tier: LoadTier = "idle"


class EdgeFlow(BaseModel):
    model_config = ConfigDict(frozen=True)

    activity_pct: float = Field(ge=0.0, le=100.0)
    throughput_mb_s: float | None = Field(default=None, ge=0.0)
    direction: EdgeDirection = "bidirectional"
    tier: LoadTier = "idle"


class TelemetrySnapshot(BaseModel):
    model_config = ConfigDict(frozen=True)

    schema_version: Literal["1.0"] = SCHEMA_VERSION_V1
    timestamp: datetime
    sys_power_watts: float | None = Field(default=None, ge=0.0)
    fan_rpm: int | None = Field(default=None, ge=0)
    thermal_throttle: bool = False
    nodes: dict[str, NodeMetrics] = Field(default_factory=dict)
    edges: dict[str, EdgeFlow] = Field(default_factory=dict)
    top_processes: list[ProcessSummary] = Field(default_factory=list)
    training_step: TrainingStepMetrics | None = None


class WsEnvelope(BaseModel):
    model_config = ConfigDict(frozen=True)

    type: Literal["topology", "snapshot"]
    payload: TopologyManifest | TelemetrySnapshot
