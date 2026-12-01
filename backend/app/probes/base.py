from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Protocol, runtime_checkable

from app.contracts import LoadTier, ProcessSummary
from app.contracts_v1 import HardwareNode, NodeMetrics


def classify_tier(pct: float) -> LoadTier:
    if pct >= 85.0:
        return "critical"
    if pct >= 65.0:
        return "elevated"
    if pct >= 5.0:
        return "nominal"
    return "idle"


@dataclass(frozen=True)
class ProbeDiscoveryResult:
    nodes: list[HardwareNode] = field(default_factory=list)
    is_unified_memory: bool = False
    provides_cpu_mem: bool = False


@dataclass(frozen=True)
class ProbeSample:
    nodes: dict[str, NodeMetrics] = field(default_factory=dict)
    sys_power_watts: float | None = None
    fan_rpm: int | None = None
    thermal_throttle: bool = False
    top_processes: list[ProcessSummary] | None = None


@runtime_checkable
class ProbeV1(Protocol):
    probe_id: str
    probe_api_version: Literal[1]

    def is_supported(self) -> bool: ...
    async def discover(self) -> ProbeDiscoveryResult: ...
    async def start(self) -> None: ...
    async def sample(self) -> ProbeSample: ...
    async def stop(self) -> None: ...
