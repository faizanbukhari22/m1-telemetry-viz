from __future__ import annotations

import platform
from typing import Any, Literal

import psutil

from app.contracts_v1 import HardwareNode, NodeCapability, NodeMetrics, VendorKind
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier


def _detect_cpu_vendor(model: str) -> VendorKind:
    lower = model.lower()
    if "apple" in lower:
        return "apple"
    if "amd" in lower or "ryzen" in lower or "epyc" in lower:
        return "amd"
    if "intel" in lower or "xeon" in lower:
        return "intel"
    return "generic"


def _safe_cpu_freq() -> Any | None:
    try:
        return psutil.cpu_freq()
    except (OSError, NotImplementedError):
        return None


class HostCpuMemProbe:
    """Universal cross-platform CPU, RAM, and swap telemetry probe via psutil."""

    probe_id: str = "host_cpu_mem"
    probe_api_version: Literal[1] = 1

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        model = platform.processor() or platform.machine() or "Host CPU"
        phys_cores = psutil.cpu_count(logical=False) or psutil.cpu_count(logical=True) or 1
        logical_cores = psutil.cpu_count(logical=True) or phys_cores
        freq = _safe_cpu_freq()
        vm = psutil.virtual_memory()

        cpu_caps: list[NodeCapability] = ["utilization"]
        cpu_specs: dict[str, str | int | float] = {
            "cores": phys_cores,
            "threads": logical_cores,
        }
        if freq is not None:
            cpu_caps.append("freq")
            if getattr(freq, "max", None):
                cpu_specs["peak_mhz"] = int(round(freq.max))

        cpu_node = HardwareNode(
            id="cpu.0",
            kind="cpu",
            label=f"CPU ({phys_cores}C/{logical_cores}T)",
            vendor=_detect_cpu_vendor(model),
            specs=cpu_specs,
            capabilities=cpu_caps,
        )
        ram_node = HardwareNode(
            id="mem.ram",
            kind="memory",
            label=f"System RAM ({round(vm.total / (1024**3))} GB)",
            vendor="generic",
            specs={"capacity_gb": round(vm.total / (1024**3), 1)},
            capabilities=["utilization", "memory"],
        )
        return ProbeDiscoveryResult(
            nodes=[cpu_node, ram_node],
            is_unified_memory=False,
            provides_cpu_mem=True,
        )

    async def start(self) -> None:
        psutil.cpu_percent(interval=None)

    async def sample(self) -> ProbeSample:
        cpu_pct = max(0.0, min(100.0, float(psutil.cpu_percent(interval=None))))
        freq = _safe_cpu_freq()
        freq_mhz = (
            int(round(freq.current))
            if freq is not None and getattr(freq, "current", None)
            else None
        )

        vm = psutil.virtual_memory()
        swap = psutil.swap_memory()
        used_gb = round(max(0.0, vm.used / (1024**3)), 2)
        total_gb = round(max(0.0, vm.total / (1024**3)), 2)
        swap_gb = round(max(0.0, swap.used / (1024**3)), 2)
        mem_pct = max(0.0, min(100.0, float(vm.percent)))

        return ProbeSample(
            nodes={
                "cpu.0": NodeMetrics(
                    utilization_pct=round(cpu_pct, 1),
                    freq_mhz=freq_mhz,
                    tier=classify_tier(cpu_pct),
                ),
                "mem.ram": NodeMetrics(
                    utilization_pct=round(mem_pct, 1),
                    used_gb=used_gb,
                    total_gb=total_gb,
                    swap_used_gb=swap_gb,
                    tier=classify_tier(mem_pct),
                ),
            }
        )

    async def stop(self) -> None:
        return None
