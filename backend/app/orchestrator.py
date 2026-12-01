from __future__ import annotations

import asyncio
import importlib.metadata
import logging
import platform
import socket
import subprocess
from datetime import datetime, timezone

from app.contracts import ProcessSummary
from app.contracts_v1 import (
    BusEdge,
    EdgeFlow,
    HardwareNode,
    HostInfo,
    NodeMetrics,
    TelemetrySnapshot,
    TopologyManifest,
)
from app.probes.amd_gpu import AmdGpuProbe
from app.probes.apple_silicon import AppleSiliconProbe
from app.probes.base import ProbeDiscoveryResult, ProbeSample, ProbeV1, classify_tier
from app.probes.host_cpu_mem import HostCpuMemProbe
from app.probes.host_io import HostIoProbe
from app.probes.nvidia_gpu import NvidiaGpuProbe

logger = logging.getLogger(__name__)


def detect_host_cpu_model() -> str:
    """Return a human-readable CPU model string for the local host."""
    if platform.system() == "Darwin":
        try:
            brand = subprocess.check_output(
                ["sysctl", "-n", "machdep.cpu.brand_string"],
                text=True,
                timeout=1.0,
            ).strip()
            if brand:
                return brand
        except Exception:
            pass
    return platform.processor() or platform.machine() or "Unknown CPU"


def infer_edges(nodes: list[HardwareNode], is_unified_memory: bool) -> list[BusEdge]:
    edges: list[BusEdge] = []
    by_id = {n.id: n for n in nodes}

    if is_unified_memory and "mem.uma" in by_id:
        for n in nodes:
            if n.kind in ("cpu", "gpu", "npu"):
                edges.append(
                    BusEdge(
                        id=f"edge.{n.id}__mem.uma",
                        source=n.id,
                        target="mem.uma",
                        bus_type="uma",
                        label="Unified Fabric",
                    )
                )
            elif n.kind == "storage":
                edges.append(
                    BusEdge(
                        id=f"edge.mem.uma__{n.id}",
                        source="mem.uma",
                        target=n.id,
                        bus_type="nvme",
                        label="NVMe I/O",
                    )
                )
            elif n.kind == "network":
                edges.append(
                    BusEdge(
                        id=f"edge.mem.uma__{n.id}",
                        source="mem.uma",
                        target=n.id,
                        bus_type="network",
                        label="Network I/O",
                    )
                )
        return edges

    primary_cpu = next((n.id for n in nodes if n.kind == "cpu"), None)
    ram_id = "mem.ram" if "mem.ram" in by_id else None

    for n in nodes:
        if n.kind == "cpu" and ram_id:
            edges.append(
                BusEdge(
                    id=f"edge.{n.id}__{ram_id}",
                    source=n.id,
                    target=ram_id,
                    bus_type="dram",
                    label="DRAM Bus",
                )
            )
        elif n.kind == "gpu":
            if primary_cpu:
                edges.append(
                    BusEdge(
                        id=f"edge.{primary_cpu}__{n.id}",
                        source=primary_cpu,
                        target=n.id,
                        bus_type="pcie",
                        label="PCIe Bus",
                    )
                )
            idx = n.specs.get("index")
            if idx is None and "." in n.id:
                suffix = n.id.rsplit(".", 1)[1]
                if suffix.isdigit():
                    idx = int(suffix)
            vram_id = f"mem.vram.{idx}" if idx is not None else None
            if vram_id and vram_id in by_id:
                edges.append(
                    BusEdge(
                        id=f"edge.{n.id}__{vram_id}",
                        source=n.id,
                        target=vram_id,
                        bus_type="fabric",
                        label="VRAM Bus",
                    )
                )
        elif n.kind == "npu":
            host_node = primary_cpu or ram_id
            if host_node:
                edges.append(
                    BusEdge(
                        id=f"edge.{host_node}__{n.id}",
                        source=host_node,
                        target=n.id,
                        bus_type="pcie",
                        label="PCIe Bus",
                    )
                )
        elif n.kind == "storage" and ram_id:
            edges.append(
                BusEdge(
                    id=f"edge.{ram_id}__{n.id}",
                    source=ram_id,
                    target=n.id,
                    bus_type="nvme",
                    label="Storage I/O",
                )
            )
        elif n.kind == "network" and ram_id:
            edges.append(
                BusEdge(
                    id=f"edge.{ram_id}__{n.id}",
                    source=ram_id,
                    target=n.id,
                    bus_type="network",
                    label="Network I/O",
                )
            )
    return edges


def load_entry_point_probes() -> list[ProbeV1]:
    loaded: list[ProbeV1] = []
    eps = importlib.metadata.entry_points(group="silicon_viz.probes")
    for ep in eps:
        try:
            factory = ep.load()
            probe = factory() if callable(factory) else factory
            if getattr(probe, "probe_api_version", None) != 1:
                logger.warning(
                    "Skipping probe %s: unsupported probe_api_version", ep.name
                )
                continue
            loaded.append(probe)
        except Exception as exc:
            logger.warning("Failed to load probe entry point %s: %s", ep.name, exc)
    return loaded


def default_probes() -> list[ProbeV1]:
    return [
        AppleSiliconProbe(),
        NvidiaGpuProbe(),
        AmdGpuProbe(),
        HostCpuMemProbe(),
        HostIoProbe(),
        *load_entry_point_probes(),
    ]


class DiscoveryOrchestrator:
    def __init__(
        self,
        probes: list[ProbeV1] | None = None,
        discover_timeout_s: float = 2.0,
        sample_timeout_s: float = 1.0,
    ) -> None:
        self._candidate_probes = probes if probes is not None else default_probes()
        self._discover_timeout_s = discover_timeout_s
        self._sample_timeout_s = sample_timeout_s
        self._active_probes: list[ProbeV1] = []
        self._manifest: TopologyManifest | None = None

    @property
    def active_probe_ids(self) -> list[str]:
        return [p.probe_id for p in self._active_probes]

    @property
    def manifest(self) -> TopologyManifest | None:
        return self._manifest

    async def discover(self) -> TopologyManifest:
        supported: list[ProbeV1] = []
        for p in self._candidate_probes:
            try:
                if p.is_supported():
                    supported.append(p)
            except Exception as exc:
                logger.warning(
                    "Probe %s is_supported() failed: %s",
                    getattr(p, "probe_id", repr(p)),
                    exc,
                )

        async def _run_one(
            probe: ProbeV1,
        ) -> tuple[ProbeV1, ProbeDiscoveryResult | None]:
            try:
                res = await asyncio.wait_for(
                    probe.discover(), timeout=self._discover_timeout_s
                )
                return probe, res
            except Exception as exc:
                logger.warning("Probe %s discovery failed: %s", probe.probe_id, exc)
                return probe, None

        results = await asyncio.gather(*(_run_one(p) for p in supported))

        # Prefer AppleSiliconProbe for CPU/RAM when present on Apple Silicon
        apple_provides_cpu_mem = any(
            p.probe_id == "apple_silicon" and r is not None and r.provides_cpu_mem
            for p, r in results
        )

        nodes: list[HardwareNode] = []
        seen_ids: set[str] = set()
        active: list[ProbeV1] = []
        is_unified = False

        for probe, res in results:
            if res is None or not res.nodes:
                continue
            if apple_provides_cpu_mem and probe.probe_id == "host_cpu_mem":
                continue
            is_unified = is_unified or res.is_unified_memory
            added = False
            for node in res.nodes:
                if node.id not in seen_ids:
                    seen_ids.add(node.id)
                    nodes.append(node)
                    added = True
            if added:
                active.append(probe)

        self._active_probes = active
        edges = infer_edges(nodes, is_unified_memory=is_unified)
        self._manifest = TopologyManifest(
            host=HostInfo(
                os=platform.system(),
                arch=platform.machine(),
                hostname=socket.gethostname(),
                cpu_model=detect_host_cpu_model(),
                is_unified_memory=is_unified,
            ),
            nodes=nodes,
            edges=edges,
        )
        return self._manifest

    async def start(self) -> None:
        for probe in self._active_probes:
            try:
                await probe.start()
            except Exception as exc:
                logger.warning("Probe %s start failed: %s", probe.probe_id, exc)

    async def stop(self) -> None:
        for probe in self._active_probes:
            try:
                await probe.stop()
            except Exception as exc:
                logger.debug("Probe %s stop error: %s", probe.probe_id, exc)

    async def sample_once(self) -> TelemetrySnapshot:
        async def _sample_one(probe: ProbeV1) -> ProbeSample | None:
            try:
                return await asyncio.wait_for(
                    probe.sample(), timeout=self._sample_timeout_s
                )
            except Exception as exc:
                logger.debug("Probe %s sample error: %s", probe.probe_id, exc)
                return None

        samples = await asyncio.gather(*(_sample_one(p) for p in self._active_probes))

        merged_nodes: dict[str, NodeMetrics] = {}
        sys_power: float | None = None
        fan_rpm: int | None = None
        throttle = False
        top_procs: list[ProcessSummary] = []

        for s in samples:
            if s is None:
                continue
            merged_nodes.update(s.nodes)
            if s.sys_power_watts is not None:
                sys_power = s.sys_power_watts
            if s.fan_rpm is not None:
                fan_rpm = s.fan_rpm
            throttle = throttle or s.thermal_throttle
            if s.top_processes is not None:
                top_procs = s.top_processes

        edges_flow: dict[str, EdgeFlow] = {}
        if self._manifest is not None:
            for edge in self._manifest.edges:
                src = merged_nodes.get(edge.source)
                dst = merged_nodes.get(edge.target)
                throughput: float | None = None
                if dst and (dst.read_mb_s is not None or dst.write_mb_s is not None):
                    throughput = round(
                        (dst.read_mb_s or 0.0) + (dst.write_mb_s or 0.0), 2
                    )
                    activity = min(
                        100.0,
                        (
                            throughput
                            / (100.0 if edge.bus_type == "network" else 500.0)
                        )
                        * 100.0,
                    )
                else:
                    src_u = (
                        src.utilization_pct
                        if src and src.utilization_pct is not None
                        else 0.0
                    )
                    dst_u = (
                        dst.utilization_pct
                        if dst and dst.utilization_pct is not None
                        else 0.0
                    )
                    activity = round(max(src_u, dst_u * 0.5), 1)
                edges_flow[edge.id] = EdgeFlow(
                    activity_pct=round(max(0.0, min(100.0, activity)), 1),
                    throughput_mb_s=throughput,
                    direction="bidirectional",
                    tier=classify_tier(activity),
                )

        return TelemetrySnapshot(
            timestamp=datetime.now(timezone.utc),
            sys_power_watts=sys_power,
            fan_rpm=fan_rpm,
            thermal_throttle=throttle,
            nodes=merged_nodes,
            edges=edges_flow,
            top_processes=top_procs,
        )
