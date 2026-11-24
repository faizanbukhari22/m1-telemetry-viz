import pytest

from app.probes.apple_silicon import (
    AppleSiliconProbe,
    parse_macmon_payload,
    resolve_sku_clocks,
)
from app.probes.base import ProbeV1


def test_resolve_sku_clocks_supports_m1_through_m4_and_fallback():
    e_m1, p_m1, g_m1 = resolve_sku_clocks("Apple M1")
    e_m4, p_m4, g_m4 = resolve_sku_clocks("Apple M4 Max")
    assert (e_m1, p_m1, g_m1) == (2064, 3204, 1278)
    assert p_m4 > p_m1
    assert g_m4 > g_m1
    assert resolve_sku_clocks("Apple M9 Future") == (2500, 4000, 1500)


def test_parse_macmon_payload_maps_all_apple_nodes():
    raw = {
        "ecpu_usage": [1800, 0.40],
        "pcpu_usage": [3204, 0.80],
        "gpu_usage": [1278, 0.90],
        "cpu_power": 12.5,
        "gpu_power": 9.2,
        "ane_power": 2.4,
        "ram_power": 1.8,
        "sys_power": 28.0,
        "temp": {"cpu_temp_avg": 68.5, "gpu_temp_avg": 64.0},
        "memory": {
            "ram_usage": 10 * 1024**3,
            "ram_total": 16 * 1024**3,
            "swap_usage": 0.5 * 1024**3,
        },
        "fan_rpm": 2400,
    }
    sample = parse_macmon_payload(raw, (2064, 3204, 1278))
    assert set(sample.nodes.keys()) == {
        "cpu.e_cluster",
        "cpu.p_cluster",
        "gpu.0",
        "npu.0",
        "mem.uma",
    }
    assert sample.nodes["cpu.p_cluster"].utilization_pct == 80.0
    assert sample.nodes["gpu.0"].utilization_pct == 90.0
    assert sample.nodes["gpu.0"].tier == "critical"
    assert sample.nodes["mem.uma"].used_gb == 10.0
    assert sample.sys_power_watts == 28.0
    assert sample.fan_rpm == 2400


@pytest.mark.asyncio
async def test_apple_silicon_probe_discover_returns_unified_topology(monkeypatch):
    monkeypatch.setattr("platform.system", lambda: "Darwin")
    monkeypatch.setattr("platform.machine", lambda: "arm64")
    monkeypatch.setattr("shutil.which", lambda cmd: "/opt/homebrew/bin/macmon")
    monkeypatch.setattr(
        "app.probes.apple_silicon._detect_apple_chip", lambda: "Apple M3 Pro"
    )
    monkeypatch.setattr(
        "psutil.virtual_memory",
        lambda: type("VM", (), {"total": 18 * 1024**3})(),
    )

    probe = AppleSiliconProbe()
    assert isinstance(probe, ProbeV1)
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert disc.is_unified_memory is True
    assert disc.provides_cpu_mem is True
    assert {n.id for n in disc.nodes} == {
        "cpu.e_cluster",
        "cpu.p_cluster",
        "gpu.0",
        "npu.0",
        "mem.uma",
    }


def test_apple_silicon_probe_is_unsupported_without_macmon_or_non_darwin(monkeypatch):
    probe = AppleSiliconProbe()
    monkeypatch.setattr("platform.system", lambda: "Linux")
    monkeypatch.setattr("platform.machine", lambda: "x86_64")
    monkeypatch.setattr("shutil.which", lambda cmd: "/usr/bin/macmon")
    assert probe.is_supported() is False

    monkeypatch.setattr("platform.system", lambda: "Darwin")
    monkeypatch.setattr("platform.machine", lambda: "arm64")
    monkeypatch.setattr("shutil.which", lambda cmd: None)
    assert probe.is_supported() is False
