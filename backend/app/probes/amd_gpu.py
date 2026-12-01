from __future__ import annotations

from pathlib import Path
from typing import Literal

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

_AMD_VENDOR_ID = "0x1002"


def _read_int(path: Path) -> int | None:
    try:
        return int(path.read_text().strip())
    except Exception:
        return None


class AmdGpuProbe:
    """Zero-dependency Linux sysfs GPU + VRAM probe for AMD Radeon/Instinct devices."""

    probe_id: str = "amd_gpu"
    probe_api_version: Literal[1] = 1

    def __init__(self, drm_root: Path = Path("/sys/class/drm")) -> None:
        self._drm_root = drm_root
        self._cards: list[tuple[int, Path]] = []

    def _find_amd_cards(self) -> list[tuple[int, Path]]:
        if not self._drm_root.is_dir():
            return []
        found: list[tuple[int, Path]] = []
        idx = 0
        candidates = [
            card
            for card in self._drm_root.glob("card[0-9]*")
            if card.name.startswith("card") and card.name[4:].isdigit()
        ]
        for card in sorted(candidates, key=lambda p: int(p.name[4:])):
            dev = card / "device"
            vendor_file = dev / "vendor"
            try:
                if not vendor_file.is_file():
                    continue
                vendor_text = vendor_file.read_text()
            except OSError:
                continue
            if vendor_text.strip().lower() == _AMD_VENDOR_ID:
                found.append((idx, dev))
                idx += 1
        return found

    def is_supported(self) -> bool:
        return len(self._find_amd_cards()) > 0

    async def discover(self) -> ProbeDiscoveryResult:
        self._cards = self._find_amd_cards()
        nodes: list[HardwareNode] = []
        for idx, dev in self._cards:
            total_b = _read_int(dev / "mem_info_vram_total") or 0
            total_gb = round(total_b / (1024**3), 1)
            nodes.append(
                HardwareNode(
                    id=f"gpu.{idx}",
                    kind="gpu",
                    label=f"AMD Radeon GPU {idx}",
                    vendor="amd",
                    specs={"index": idx},
                    capabilities=["utilization", "power", "temp"],
                )
            )
            if total_b > 0:
                nodes.append(
                    HardwareNode(
                        id=f"mem.vram.{idx}",
                        kind="memory",
                        label=f"GPU {idx} VRAM ({round(total_gb)} GB)",
                        vendor="amd",
                        specs={"capacity_gb": total_gb, "gpu_index": idx},
                        capabilities=["utilization", "memory"],
                    )
                )
        return ProbeDiscoveryResult(nodes=nodes)

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        metrics: dict[str, NodeMetrics] = {}
        for idx, dev in self._cards:
            busy = max(0.0, min(100.0, float(_read_int(dev / "gpu_busy_percent") or 0)))
            temp_c: float | None = None
            power_w: float | None = None
            hwmon_dir = dev / "hwmon"
            if hwmon_dir.is_dir():
                for hm in sorted(hwmon_dir.glob("hwmon*")):
                    t = _read_int(hm / "temp1_input")
                    if t is not None:
                        temp_c = round(max(0.0, min(130.0, t / 1000.0)), 1)
                    p = _read_int(hm / "power1_average")
                    if p is None:
                        p = _read_int(hm / "power1_input")
                    if p is not None:
                        power_w = round(max(0.0, p / 1_000_000.0), 2)
                    break

            metrics[f"gpu.{idx}"] = NodeMetrics(
                utilization_pct=round(busy, 1),
                temp_c=temp_c,
                power_watts=power_w,
                tier=classify_tier(busy),
            )

            used_b = _read_int(dev / "mem_info_vram_used")
            total_b = _read_int(dev / "mem_info_vram_total")
            if used_b is not None and total_b and total_b > 0:
                used_gb = round(max(0.0, used_b) / (1024**3), 2)
                total_gb = round(total_b / (1024**3), 2)
                pct = round(max(0.0, min(100.0, (used_b / total_b) * 100.0)), 1)
                metrics[f"mem.vram.{idx}"] = NodeMetrics(
                    utilization_pct=pct,
                    used_gb=used_gb,
                    total_gb=total_gb,
                    tier=classify_tier(pct),
                )
        return ProbeSample(nodes=metrics)

    async def stop(self) -> None:
        return None
