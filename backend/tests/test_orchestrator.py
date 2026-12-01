from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Literal

import pytest

from app.broadcaster_v1 import UniversalBroadcaster
from app.contracts import TrainingStepMetrics
from app.contracts_v1 import HardwareNode, NodeMetrics, TelemetrySnapshot
from app.orchestrator import (
    DiscoveryOrchestrator,
    detect_host_cpu_model,
    infer_edges,
    load_entry_point_probes,
)
from app.probes.base import ProbeDiscoveryResult, ProbeSample


class _FakeProbe:
    probe_api_version: Literal[1] = 1

    def __init__(
        self,
        pid: str,
        nodes: list[HardwareNode],
        fail: bool = False,
        delay: float = 0.0,
        unified: bool = False,
        provides_cpu_mem: bool = False,
    ) -> None:
        self.probe_id = pid
        self._nodes = nodes
        self._fail = fail
        self._delay = delay
        self._unified = unified
        self._provides_cpu_mem = provides_cpu_mem

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._fail:
            raise RuntimeError("boom")
        return ProbeDiscoveryResult(
            nodes=self._nodes,
            is_unified_memory=self._unified,
            provides_cpu_mem=self._provides_cpu_mem,
        )

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        return ProbeSample(
            nodes={
                n.id: NodeMetrics(utilization_pct=50.0, tier="nominal")
                for n in self._nodes
            }
        )

    async def stop(self) -> None:
        return None


def test_infer_edges_discrete_vs_unified() -> None:
    discrete_nodes = [
        HardwareNode(id="cpu.0", kind="cpu", label="CPU"),
        HardwareNode(id="gpu.0", kind="gpu", label="RTX"),
        HardwareNode(id="mem.ram", kind="memory", label="RAM"),
        HardwareNode(id="mem.vram.0", kind="memory", label="VRAM", specs={"gpu_index": 0}),
        HardwareNode(id="storage.nvme0", kind="storage", label="NVMe"),
        HardwareNode(id="net.0", kind="network", label="NIC"),
    ]
    edges = infer_edges(discrete_nodes, is_unified_memory=False)
    pairs = {(e.source, e.target, e.bus_type) for e in edges}
    assert ("cpu.0", "mem.ram", "dram") in pairs
    assert ("cpu.0", "gpu.0", "pcie") in pairs
    assert ("gpu.0", "mem.vram.0", "fabric") in pairs
    assert ("mem.ram", "storage.nvme0", "nvme") in pairs
    assert ("mem.ram", "net.0", "network") in pairs

    unified_nodes = [
        HardwareNode(id="cpu.e_cluster", kind="cpu", label="E-Cluster"),
        HardwareNode(id="cpu.p_cluster", kind="cpu", label="P-Cluster"),
        HardwareNode(id="gpu.0", kind="gpu", label="Apple GPU"),
        HardwareNode(id="npu.0", kind="npu", label="ANE"),
        HardwareNode(id="mem.uma", kind="memory", label="Unified Memory"),
        HardwareNode(id="storage.nvme0", kind="storage", label="SSD"),
        HardwareNode(id="net.0", kind="network", label="Wi-Fi"),
    ]
    uma_edges = infer_edges(unified_nodes, is_unified_memory=True)
    uma_pairs = {(e.source, e.target, e.bus_type) for e in uma_edges}
    assert ("cpu.e_cluster", "mem.uma", "uma") in uma_pairs
    assert ("cpu.p_cluster", "mem.uma", "uma") in uma_pairs
    assert ("gpu.0", "mem.uma", "uma") in uma_pairs
    assert ("npu.0", "mem.uma", "uma") in uma_pairs
    assert ("mem.uma", "storage.nvme0", "nvme") in uma_pairs
    assert ("mem.uma", "net.0", "network") in uma_pairs


@pytest.mark.asyncio
async def test_orchestrator_isolates_failing_and_slow_probes() -> None:
    good = _FakeProbe("good", [HardwareNode(id="cpu.0", kind="cpu", label="CPU")])
    bad = _FakeProbe(
        "bad", [HardwareNode(id="gpu.0", kind="gpu", label="GPU")], fail=True
    )
    slow = _FakeProbe(
        "slow", [HardwareNode(id="npu.0", kind="npu", label="NPU")], delay=1.0
    )

    orch = DiscoveryOrchestrator(probes=[good, bad, slow], discover_timeout_s=0.1)
    manifest = await orch.discover()
    assert manifest.schema_version == "1.0"
    assert [n.id for n in manifest.nodes] == ["cpu.0"]
    assert orch.active_probe_ids == ["good"]

    snap = await orch.sample_once()
    assert snap.schema_version == "1.0"
    assert snap.nodes["cpu.0"].utilization_pct == 50.0


@pytest.mark.asyncio
async def test_orchestrator_prefers_apple_silicon_over_host_cpu_mem() -> None:
    apple = _FakeProbe(
        "apple_silicon",
        [
            HardwareNode(id="cpu.p_cluster", kind="cpu", label="P-Cluster"),
            HardwareNode(id="mem.uma", kind="memory", label="UMA"),
        ],
        unified=True,
        provides_cpu_mem=True,
    )
    host = _FakeProbe(
        "host_cpu_mem",
        [
            HardwareNode(id="cpu.0", kind="cpu", label="Generic CPU"),
            HardwareNode(id="mem.ram", kind="memory", label="Generic RAM"),
        ],
        provides_cpu_mem=True,
    )
    orch = DiscoveryOrchestrator(probes=[apple, host])
    manifest = await orch.discover()
    assert orch.active_probe_ids == ["apple_silicon"]
    assert {n.id for n in manifest.nodes} == {"cpu.p_cluster", "mem.uma"}
    assert manifest.host.is_unified_memory is True


def test_load_entry_point_probes_filters_unsupported_api_version(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    v1_probe = _FakeProbe("plugin_v1", [HardwareNode(id="npu.1", kind="npu", label="V1")])

    class _V2Probe:
        probe_id = "plugin_v2"
        probe_api_version = 2

    def fake_entry_points(*, group: str):  # type: ignore[no-untyped-def]
        assert group == "silicon_viz.probes"
        return [
            SimpleNamespace(name="good_v1", load=lambda: (lambda: v1_probe)),
            SimpleNamespace(name="bad_v2", load=lambda: _V2Probe),
            SimpleNamespace(name="broken", load=lambda: (_ for _ in ()).throw(RuntimeError("load fail"))),
        ]

    monkeypatch.setattr("importlib.metadata.entry_points", fake_entry_points)
    loaded = load_entry_point_probes()
    assert [p.probe_id for p in loaded] == ["plugin_v1"]


@pytest.mark.asyncio
async def test_universal_broadcaster_backpressure_and_training_ttl() -> None:
    now = 100.0
    hub = UniversalBroadcaster(
        orchestrator=DiscoveryOrchestrator(probes=[]),
        client_queue_maxsize=2,
        training_ttl_s=10.0,
        clock_fn=lambda: now,
    )
    step = TrainingStepMetrics(
        run_name="v1-run",
        step=7,
        data_load_ms=2.0,
        forward_backward_ms=30.0,
        optimizer_sync_ms=3.0,
        updated_at=datetime.now(timezone.utc),
    )
    hub.set_training_step(step)

    def _snap(power: float) -> TelemetrySnapshot:
        return TelemetrySnapshot(
            timestamp=datetime.now(timezone.utc),
            sys_power_watts=power,
        )

    async with hub.subscribe() as q:
        hub.publish(_snap(10.0))
        hub.publish(_snap(20.0))
        hub.publish(_snap(30.0))
        assert q.qsize() == 2
        s1 = q.get_nowait()
        s2 = q.get_nowait()
        assert s1.sys_power_watts == 20.0
        assert s2.sys_power_watts == 30.0
        assert s2.training_step is not None
        assert s2.training_step.step == 7

        now = 111.0
        hub.publish(_snap(5.0))
        s3 = q.get_nowait()
        assert s3.training_step is None


def test_infer_edges_wires_discrete_npu_via_pcie() -> None:
    nodes_with_cpu = [
        HardwareNode(id="cpu.0", kind="cpu", label="CPU"),
        HardwareNode(id="mem.ram", kind="memory", label="RAM"),
        HardwareNode(id="npu.0", kind="npu", label="Discrete NPU"),
    ]
    edges = infer_edges(nodes_with_cpu, is_unified_memory=False)
    pairs = {(e.source, e.target, e.bus_type) for e in edges}
    assert ("cpu.0", "npu.0", "pcie") in pairs

    nodes_ram_only = [
        HardwareNode(id="mem.ram", kind="memory", label="RAM"),
        HardwareNode(id="npu.0", kind="npu", label="Discrete NPU"),
    ]
    ram_edges = infer_edges(nodes_ram_only, is_unified_memory=False)
    ram_pairs = {(e.source, e.target, e.bus_type) for e in ram_edges}
    assert ("mem.ram", "npu.0", "pcie") in ram_pairs


@pytest.mark.asyncio
async def test_orchestrator_isolates_is_supported_exception() -> None:
    class _BrokenSupportProbe(_FakeProbe):
        def is_supported(self) -> bool:
            raise RuntimeError("broken support check")

    good = _FakeProbe("good", [HardwareNode(id="cpu.0", kind="cpu", label="CPU")])
    broken = _BrokenSupportProbe("broken", [HardwareNode(id="gpu.0", kind="gpu", label="GPU")])
    orch = DiscoveryOrchestrator(probes=[broken, good])
    manifest = await orch.discover()
    assert orch.active_probe_ids == ["good"]
    assert [n.id for n in manifest.nodes] == ["cpu.0"]


@pytest.mark.asyncio
async def test_universal_broadcaster_survives_transient_sample_error() -> None:
    class _FlakyOrchestrator(DiscoveryOrchestrator):
        def __init__(self) -> None:
            super().__init__(probes=[])
            self.calls = 0

        async def sample_once(self) -> TelemetrySnapshot:
            self.calls += 1
            if self.calls == 1:
                raise RuntimeError("transient sample failure")
            return TelemetrySnapshot(
                timestamp=datetime.now(timezone.utc),
                sys_power_watts=42.0,
            )

    orch = _FlakyOrchestrator()
    hub = UniversalBroadcaster(orchestrator=orch, interval_s=0.05)
    await hub.start()
    try:
        async with hub.subscribe() as q:
            snap = await asyncio.wait_for(q.get(), timeout=1.5)
            assert snap.sys_power_watts == 42.0
            assert orch.calls >= 2
    finally:
        await hub.stop()


def test_detect_host_cpu_model_uses_sysctl_on_macos(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.orchestrator as orch_mod

    monkeypatch.setattr(orch_mod.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(orch_mod.platform, "processor", lambda: "arm")
    monkeypatch.setattr(
        orch_mod.subprocess,
        "check_output",
        lambda *args, **kwargs: "Apple M1\n",
    )
    assert detect_host_cpu_model() == "Apple M1"


def test_detect_host_cpu_model_falls_back_when_sysctl_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.orchestrator as orch_mod

    monkeypatch.setattr(orch_mod.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(orch_mod.platform, "processor", lambda: "arm")
    monkeypatch.setattr(
        orch_mod.subprocess,
        "check_output",
        lambda *args, **kwargs: (_ for _ in ()).throw(OSError("no sysctl")),
    )
    assert detect_host_cpu_model() == "arm"
