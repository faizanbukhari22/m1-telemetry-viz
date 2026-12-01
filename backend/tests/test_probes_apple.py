import asyncio
import json
from pathlib import Path

import pytest

from app.probes.apple_silicon import (
    AppleSiliconProbe,
    parse_macmon_payload,
    resolve_macmon_binary,
    resolve_sku_clocks,
)
from app.probes.base import ProbeV1

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "macmon_sample.ndjson"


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
    assert sample.nodes["cpu.e_cluster"].utilization_pct == 40.0
    assert sample.nodes["cpu.e_cluster"].active_utilization_pct is None
    assert sample.nodes["cpu.p_cluster"].utilization_pct == 80.0
    assert sample.nodes["gpu.0"].utilization_pct == 90.0
    assert sample.nodes["gpu.0"].tier == "critical"
    assert sample.nodes["mem.uma"].used_gb == 10.0
    assert sample.sys_power_watts == 28.0
    assert sample.fan_rpm == 2400


def test_parse_macmon_payload_reads_fixture_without_double_scaling():
    lines = FIXTURE_PATH.read_text(encoding="utf-8").splitlines()
    raw1 = json.loads(lines[0])
    s1 = parse_macmon_payload(raw1, resolve_sku_clocks("Apple M1"))
    assert s1.nodes["cpu.e_cluster"].freq_mhz == 1578
    assert s1.nodes["cpu.e_cluster"].utilization_pct == pytest.approx(16.5, abs=0.1)
    assert s1.nodes["cpu.e_cluster"].active_utilization_pct == pytest.approx(21.6, abs=0.1)
    assert s1.nodes["cpu.p_cluster"].freq_mhz == 1684
    assert s1.nodes["cpu.p_cluster"].utilization_pct == pytest.approx(9.1, abs=0.1)
    assert s1.nodes["cpu.p_cluster"].active_utilization_pct == pytest.approx(17.5, abs=0.1)
    assert s1.nodes["gpu.0"].freq_mhz == 710
    assert s1.nodes["gpu.0"].utilization_pct == pytest.approx(13.1, abs=0.1)
    assert s1.nodes["gpu.0"].active_utilization_pct == pytest.approx(23.6, abs=0.1)
    assert s1.nodes["gpu.0"].temp_c is None
    assert s1.sys_power_watts == pytest.approx(10.77, abs=0.01)

    raw2 = json.loads(lines[1])
    s2 = parse_macmon_payload(raw2, resolve_sku_clocks("Apple M1"))
    assert s2.nodes["cpu.e_cluster"].utilization_pct == 42.0
    assert s2.nodes["cpu.p_cluster"].utilization_pct == 78.0
    assert s2.nodes["gpu.0"].utilization_pct == 88.0
    # sys_power absent -> falls back to all_power
    assert s2.sys_power_watts == pytest.approx(14.82, abs=0.01)


def test_parse_macmon_payload_handles_nulls_fans_and_power_fallbacks():
    raw = {
        "ecpu_usage": [1032, None],
        "ecpu_active_ratio": 0.5,
        "pcpu_usage": None,
        "gpu_usage": [None, None],
        "cpu_power": None,
        "gpu_power": None,
        "ane_power": None,
        "ram_power": None,
        "sys_power": None,
        "all_power": None,
        "chip_power": 9.5,
        "temp": {"cpu_temp_avg": None, "gpu_temp_avg": None},
        "memory": {"ram_usage": None, "ram_total": None, "swap_usage": None},
        "fan_rpm": None,
        "fans": [{"name": "left", "rpm": 2150.4}],
    }
    sample = parse_macmon_payload(raw, (2064, 3204, 1278))
    # Missing *_usage[1] with *_active_ratio falls back to freq-scaled active ratio
    assert sample.nodes["cpu.e_cluster"].active_utilization_pct == 50.0
    assert sample.nodes["cpu.e_cluster"].utilization_pct == 25.0
    assert sample.nodes["cpu.p_cluster"].utilization_pct == 0.0
    assert sample.nodes["gpu.0"].utilization_pct == 0.0
    assert sample.nodes["mem.uma"].used_gb == 0.0
    assert sample.nodes["mem.uma"].total_gb == 1.0
    assert sample.sys_power_watts == 9.5
    assert sample.fan_rpm == 2150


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


def test_resolve_macmon_binary_checks_homebrew_fallbacks(monkeypatch):
    monkeypatch.setattr(
        "shutil.which",
        lambda cmd: "/opt/homebrew/bin/macmon" if cmd == "/opt/homebrew/bin/macmon" else None,
    )
    assert resolve_macmon_binary() == "/opt/homebrew/bin/macmon"
    assert AppleSiliconProbe.resolve_macmon_binary() == "/opt/homebrew/bin/macmon"

    monkeypatch.setattr("platform.system", lambda: "Darwin")
    monkeypatch.setattr("platform.machine", lambda: "arm64")
    probe = AppleSiliconProbe()
    assert probe.is_supported() is True

    monkeypatch.setattr(
        "shutil.which",
        lambda cmd: "/usr/local/bin/macmon" if cmd == "/usr/local/bin/macmon" else None,
    )
    assert resolve_macmon_binary() == "/usr/local/bin/macmon"


class _FakeStdout:
    def __init__(self, items: list[bytes | str]) -> None:
        self._items = list(items)

    async def readline(self) -> bytes:
        if not self._items:
            return b""
        item = self._items.pop(0)
        if item in ("STALL", "HOLD"):
            await asyncio.sleep(5.0)
            return b""
        assert isinstance(item, bytes)
        return item


class _FakeProcess:
    def __init__(self, items: list[bytes | str]) -> None:
        self.stdout = _FakeStdout(items)
        self.returncode: int | None = None
        self.terminated = False

    def terminate(self) -> None:
        self.terminated = True
        self.returncode = -15

    def kill(self) -> None:
        self.terminated = True
        self.returncode = -9

    async def wait(self) -> int:
        if self.returncode is None:
            self.returncode = 0
        return self.returncode


@pytest.mark.asyncio
async def test_apple_silicon_probe_watch_loop_restarts_on_eof_and_timeout(monkeypatch):
    lines = FIXTURE_PATH.read_text(encoding="utf-8").splitlines()
    line1 = lines[0].encode("utf-8") + b"\n"
    line2 = lines[1].encode("utf-8") + b"\n"
    spawns: list[tuple[tuple, _FakeProcess]] = []

    monkeypatch.setattr(
        "shutil.which",
        lambda cmd: "/opt/homebrew/bin/macmon" if cmd == "/opt/homebrew/bin/macmon" else None,
    )

    async def fake_exec(*args, **kwargs):  # type: ignore[no-untyped-def]
        if len(spawns) == 0:
            proc = _FakeProcess([b"not-json\n", line1, b""])
        elif len(spawns) == 1:
            proc = _FakeProcess(["STALL"])
        else:
            proc = _FakeProcess([line2, "HOLD"])
        spawns.append((args, proc))
        return proc

    monkeypatch.setattr("asyncio.create_subprocess_exec", fake_exec)
    probe = AppleSiliconProbe(interval_ms=500, read_timeout_s=0.05, restart_backoff_s=0.01)
    probe._clocks = resolve_sku_clocks("Apple M1")
    await probe.start()
    try:
        for _ in range(100):
            s = await probe.sample()
            if s.sys_power_watts == pytest.approx(14.82, abs=0.01):
                break
            await asyncio.sleep(0.02)
        s = await probe.sample()
        assert len(spawns) >= 3
        assert spawns[0][0][0] == "/opt/homebrew/bin/macmon"
        assert s.sys_power_watts == pytest.approx(14.82, abs=0.01)
        assert s.nodes["gpu.0"].utilization_pct == 88.0
        assert spawns[0][1].terminated is True
        assert spawns[1][1].terminated is True
    finally:
        await probe.stop()


@pytest.mark.asyncio
async def test_apple_silicon_probe_terminate_proc_handles_process_lookup_error():
    class _GoneOnTerminate:
        returncode = None

        def terminate(self) -> None:
            raise ProcessLookupError

        def kill(self) -> None:
            raise AssertionError("kill should not be called")

        async def wait(self) -> int:
            return 0

    class _GoneOnKillAndWait:
        returncode = None

        def terminate(self) -> None:
            return None

        def kill(self) -> None:
            raise ProcessLookupError

        async def wait(self) -> int:
            await asyncio.sleep(5.0)
            return 0

    class _GoneOnSecondWait:
        returncode = None

        def __init__(self) -> None:
            self.wait_calls = 0

        def terminate(self) -> None:
            return None

        def kill(self) -> None:
            return None

        async def wait(self) -> int:
            self.wait_calls += 1
            if self.wait_calls == 1:
                await asyncio.sleep(5.0)
            raise ProcessLookupError

    probe = AppleSiliconProbe()
    for fake in (_GoneOnTerminate(), _GoneOnKillAndWait(), _GoneOnSecondWait()):
        probe._proc = fake  # type: ignore[assignment]
        await probe._terminate_proc()
        assert probe._proc is None
