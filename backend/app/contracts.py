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
    gpu_alloc_gb: float = Field(default=0.0, ge=0.0)
    gpu_in_use_gb: float = Field(default=0.0, ge=0.0)
    tier: LoadTier


class IoBusState(BaseModel):
    model_config = ConfigDict(frozen=True)

    read_mb_s: float = Field(ge=0.0)
    write_mb_s: float = Field(ge=0.0)
    tier: LoadTier


class ProcessSummary(BaseModel):
    model_config = ConfigDict(frozen=True)

    pid: int = Field(ge=0)
    name: str
    cpu_pct: float = Field(ge=0.0)
    memory_mb: float = Field(ge=0.0)


class TrainingStepMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    run_name: str
    step: int = Field(ge=0)
    data_load_ms: float = Field(ge=0.0)
    forward_backward_ms: float = Field(ge=0.0)
    optimizer_sync_ms: float = Field(ge=0.0)
    tokens_per_sec: float | None = Field(default=None, ge=0.0)
    loss: float | None = Field(default=None)
    updated_at: datetime


class TelemetryFrame(BaseModel):
    model_config = ConfigDict(frozen=True)

    timestamp: datetime
    soc_power_watts: float = Field(ge=0.0)
    sys_power_watts: float | None = Field(default=None, ge=0.0)
    fan_rpm: int | None = Field(default=None, ge=0)
    thermal_throttle: bool = Field(default=False)
    e_cluster: ComputeBlock
    p_cluster: ComputeBlock
    gpu: ComputeBlock
    ane_power_watts: float = Field(ge=0.0)
    ane_tier: LoadTier
    memory: MemoryState
    ssd: IoBusState
    network: IoBusState
    top_processes: list[ProcessSummary] = Field(default_factory=list)
    training_step: TrainingStepMetrics | None = Field(default=None)
