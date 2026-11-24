from types import SimpleNamespace
import pytest

from app.probes.base import ProbeV1
from app.probes.host_cpu_mem import HostCpuMemProbe
from app.probes.host_io import HostIoProbe


@pytest.mark.asyncio
async def test_host_cpu_mem_probe_discover_and_sample(monkeypatch):
    monkeypatch.setattr("psutil.cpu_count", lambda logical=True: 16 if logical else 8)
    monkeypatch.setattr("psutil.cpu_percent", lambda interval=None: 37.5)
    monkeypatch.setattr(
        "psutil.cpu_freq",
        lambda: SimpleNamespace(current=3400.0, max=4800.0),
    )
    monkeypatch.setattr(
        "psutil.virtual_memory",
        lambda: SimpleNamespace(
            total=32 * 1024**3, used=16 * 1024**3, percent=50.0
        ),
    )
    monkeypatch.setattr(
        "psutil.swap_memory",
        lambda: SimpleNamespace(used=1 * 1024**3),
    )

    probe = HostCpuMemProbe()
    assert isinstance(probe, ProbeV1)
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert disc.provides_cpu_mem is True
    assert disc.is_unified_memory is False
    ids = {n.id for n in disc.nodes}
    assert ids == {"cpu.0", "mem.ram"}

    await probe.start()
    snap = await probe.sample()
    assert snap.nodes["cpu.0"].utilization_pct == 37.5
    assert snap.nodes["cpu.0"].freq_mhz == 3400
    assert snap.nodes["mem.ram"].used_gb == 16.0
    assert snap.nodes["mem.ram"].total_gb == 32.0
    assert snap.nodes["mem.ram"].swap_used_gb == 1.0
    await probe.stop()


@pytest.mark.asyncio
async def test_host_cpu_mem_probe_handles_missing_cpu_freq(monkeypatch):
    monkeypatch.setattr("psutil.cpu_count", lambda logical=True: 4)
    monkeypatch.setattr("psutil.cpu_percent", lambda interval=None: 12.0)
    monkeypatch.setattr("psutil.cpu_freq", lambda: None)
    monkeypatch.setattr(
        "psutil.virtual_memory",
        lambda: SimpleNamespace(total=8 * 1024**3, used=4 * 1024**3, percent=50.0),
    )
    monkeypatch.setattr("psutil.swap_memory", lambda: SimpleNamespace(used=0))

    probe = HostCpuMemProbe()
    disc = await probe.discover()
    cpu_node = next(n for n in disc.nodes if n.id == "cpu.0")
    assert "freq" not in cpu_node.capabilities

    snap = await probe.sample()
    assert snap.nodes["cpu.0"].freq_mhz is None
    assert snap.nodes["cpu.0"].tier == "nominal"


@pytest.mark.asyncio
async def test_host_io_probe_clamps_negative_deltas(monkeypatch):
    ticks = iter([100.0, 101.0, 102.0])
    disk_samples = iter([
        {"nvme0n1": SimpleNamespace(read_bytes=10_000_000, write_bytes=5_000_000)},
        {"nvme0n1": SimpleNamespace(read_bytes=20_000_000, write_bytes=15_000_000)},
        {"nvme0n1": SimpleNamespace(read_bytes=1_000_000, write_bytes=500_000)},
    ])
    net_samples = iter([
        {"en0": SimpleNamespace(bytes_recv=1_000_000, bytes_sent=500_000)},
        {"en0": SimpleNamespace(bytes_recv=3_000_000, bytes_sent=1_500_000)},
        {"en0": SimpleNamespace(bytes_recv=100, bytes_sent=100)},
    ])

    monkeypatch.setattr("psutil.disk_io_counters", lambda perdisk=False: next(disk_samples))
    monkeypatch.setattr("psutil.net_io_counters", lambda pernic=False: next(net_samples))

    probe = HostIoProbe(clock_fn=lambda: next(ticks), process_sampler=lambda: [])
    assert isinstance(probe, ProbeV1)
    assert probe.is_supported() is True
    disc = await probe.discover()
    ids = {n.id for n in disc.nodes}
    assert "storage.nvme0n1" in ids
    assert "net.en0" in ids

    s1 = await probe.sample()
    assert s1.nodes["storage.nvme0n1"].read_mb_s == pytest.approx(10.0, abs=0.1)
    assert s1.nodes["net.en0"].read_mb_s == pytest.approx(2.0, abs=0.1)

    s2 = await probe.sample()
    assert s2.nodes["storage.nvme0n1"].read_mb_s == 0.0
    assert s2.nodes["net.en0"].read_mb_s == 0.0
