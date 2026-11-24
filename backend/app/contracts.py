from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

LoadTier = Literal["idle", "nominal", "elevated", "critical"]


class ComputeBlock(BaseModel):
    model_config = ConfigDict(frozen=True)

    utilization_pct: float = Field(ge=0.0, le=100.0)
    active_utilization_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    freq_mhz: int = Field(ge=0)
    power_watts: float = Field(ge=0.0)
    temp_c: float | None = Field(default=None, ge=0.0, le=120.0)
    tier: LoadTier


class MemoryState(BaseModel):
    model_config = ConfigDict(frozen=True)

    used_gb: float = Field(ge=0.0)
    total_gb: float = Field(gt=0.0)
    swap_used_gb: float = Field(ge=0.0)
    pressure_pct: float = Field(ge=0.0, le=100.0)
    power_watts: float = Field(ge=0.0)
    tier: LoadTier


class IoBusState(BaseModel):
    model_config = ConfigDict(frozen=True)

    read_mb_s: float = Field(ge=0.0)
    write_mb_s: float = Field(ge=0.0)
    tier: LoadTier


class TelemetryFrame(BaseModel):
    model_config = ConfigDict(frozen=True)

    timestamp: datetime
    soc_power_watts: float = Field(ge=0.0)
    e_cluster: ComputeBlock
    p_cluster: ComputeBlock
    gpu: ComputeBlock
    ane_power_watts: float = Field(ge=0.0)
    ane_tier: LoadTier
    memory: MemoryState
    ssd: IoBusState
    network: IoBusState
