from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from fastapi.testclient import TestClient

from app.broadcaster import TelemetryBroadcaster
from app.collectors.host_io import HostIoSampler
from app.collectors.macmon import (
    MacmonCollector,
    detect_thermal_throttle,
    parse_macmon_line,
)
from app.collectors.processes import ProcessSampler
from app.contracts import (
    ComputeBlock,
    IoBusState,
    MemoryState,
    TelemetryFrame,
    TrainingStepMetrics,
)
from app.main import create_app

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "macmon_sample.ndjson"


def _make_stub_io_sampler() -> HostIoSampler:
    disk_calls = iter(
        [
            SimpleNamespace(read_bytes=1_000_000, write_bytes=2_000_000),
            SimpleNamespace(read_bytes=11_000_000, write_bytes=7_000_000),
            SimpleNamespace(read_bytes=11_000_000, write_bytes=7_000_000),
        ]
    )
    net_calls = iter(
        [
            SimpleNamespace(bytes_recv=500_000, bytes_sent=500_000),
            SimpleNamespace(bytes_recv=2_500_000, bytes_sent=1_500_000),
            SimpleNamespace(bytes_recv=2_500_000, bytes_sent=1_500_000),
        ]
    )
    times = iter([100.0, 101.0, 102.0])
    return HostIoSampler(
        disk_io_fn=lambda: next(disk_calls),
        net_io_fn=lambda: next(net_calls),
        clock_fn=lambda: next(times),
    )


def test_parse_fixture_lines() -> None:
    lines = FIXTURE_PATH.read_text(encoding="utf-8").splitlines()
    assert len(lines) >= 2

    sampler = _make_stub_io_sampler()

    frame1 = parse_macmon_line(lines[0], sampler)
    assert frame1 is not None
    assert frame1.soc_power_watts == pytest.approx(1.26, abs=0.01)
    assert frame1.e_cluster.freq_mhz == 1578
    assert frame1.e_cluster.utilization_pct == pytest.approx(16.5, abs=0.1)
    assert frame1.e_cluster.active_utilization_pct == pytest.approx(21.6, abs=0.1)
    assert frame1.e_cluster.tier == "nominal"
    assert frame1.p_cluster.freq_mhz == 1684
    assert frame1.p_cluster.active_utilization_pct == pytest.approx(17.5, abs=0.1)
    assert frame1.p_cluster.tier == "idle"
    assert frame1.gpu.active_utilization_pct == pytest.approx(23.6, abs=0.1)
    assert frame1.gpu.temp_c is None
    assert frame1.memory.total_gb == pytest.approx(16.0, abs=0.01)
    assert frame1.memory.gpu_alloc_gb == pytest.approx(2.54, abs=0.02)
    assert frame1.memory.gpu_in_use_gb == pytest.approx(0.44, abs=0.02)
    assert frame1.sys_power_watts == pytest.approx(10.77, abs=0.01)
    assert frame1.memory.pressure_pct == 65.0
    assert frame1.memory.tier == "critical"  # swap_usage is ~3.54 GB >= 2.0 GB

    frame2 = parse_macmon_line(lines[1], sampler)
    assert frame2 is not None
    assert frame2.ane_power_watts == pytest.approx(3.45, abs=0.01)
    assert frame2.ane_tier == "elevated"
    assert frame2.gpu.tier == "critical"
    assert frame2.p_cluster.tier == "elevated"
    assert frame2.ssd.read_mb_s == pytest.approx(10.0, abs=0.01)
    assert frame2.ssd.write_mb_s == pytest.approx(5.0, abs=0.01)
    assert frame2.network.read_mb_s == pytest.approx(2.0, abs=0.01)
    assert frame2.network.write_mb_s == pytest.approx(1.0, abs=0.01)


def test_parse_malformed_ndjson_returns_none() -> None:
    sampler = _make_stub_io_sampler()
    assert parse_macmon_line("", sampler) is None
    assert parse_macmon_line("   \n", sampler) is None
    assert parse_macmon_line('Error: "No CPU frequencies found"', sampler) is None
    assert parse_macmon_line("{not valid json", sampler) is None
    assert parse_macmon_line('{"memory": {"ram_total": -5}}', sampler) is None


def test_host_io_negative_delta_clamped_to_zero() -> None:
    disk_calls = iter(
        [
            SimpleNamespace(read_bytes=50_000_000, write_bytes=80_000_000),
            # Simulate macOS sleep/wake counter reset
            SimpleNamespace(read_bytes=1_000_000, write_bytes=2_000_000),
        ]
    )
    net_calls = iter(
        [
            SimpleNamespace(bytes_recv=20_000_000, bytes_sent=10_000_000),
            SimpleNamespace(bytes_recv=500_000, bytes_sent=250_000),
        ]
    )
    times = iter([10.0, 11.0])
    sampler = HostIoSampler(
        disk_io_fn=lambda: next(disk_calls),
        net_io_fn=lambda: next(net_calls),
        clock_fn=lambda: next(times),
    )

    first = sampler.sample()
    assert first.ssd.read_mb_s == 0.0
    assert first.network.read_mb_s == 0.0

    second = sampler.sample()
    assert second.ssd.read_mb_s == 0.0
    assert second.ssd.write_mb_s == 0.0
    assert second.ssd.tier == "idle"
    assert second.network.read_mb_s == 0.0
    assert second.network.write_mb_s == 0.0
    assert second.network.tier == "idle"


class _FakeStdout:
    def __init__(self, items: list[bytes | str]) -> None:
        self._items = list(items)

    async def readline(self) -> bytes:
        if not self._items:
            return b""
        item = self._items.pop(0)
        if item == "STALL":
            await asyncio.sleep(5.0)
            return b""
        assert isinstance(item, bytes)
        return item


class _FakeProcess:
    def __init__(self, pid: int, items: list[bytes | str]) -> None:
        self.pid = pid
        self.stdout = _FakeStdout(items)
        self.stderr = _FakeStdout([])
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
async def test_collector_eof_and_restart() -> None:
    sample_line = FIXTURE_PATH.read_text(encoding="utf-8").splitlines()[0].encode() + b"\n"
    spawns: list[_FakeProcess] = []

    async def fake_spawn(*args, **kwargs):  # type: ignore[no-untyped-def]
        if len(spawns) == 0:
            # First process emits malformed line, one valid line, then EOF
            proc = _FakeProcess(1001, [b"corrupt\n", sample_line, b""])
        else:
            # Second process emits another valid line
            proc = _FakeProcess(1002, [sample_line])
        spawns.append(proc)
        return proc

    collector = MacmonCollector(
        read_timeout_s=0.5,
        restart_backoff_s=0.01,
        spawn_fn=fake_spawn,
    )

    frames: list[TelemetryFrame] = []
    async for frame in collector.stream():
        frames.append(frame)
        if len(frames) == 2:
            await collector.stop()
            break

    assert len(frames) == 2
    assert len(spawns) == 2
    assert spawns[0].terminated


@pytest.mark.asyncio
async def test_collector_watchdog_timeout_restarts_stalled_subprocess() -> None:
    sample_line = FIXTURE_PATH.read_text(encoding="utf-8").splitlines()[0].encode() + b"\n"
    spawns: list[_FakeProcess] = []

    async def fake_spawn(*args, **kwargs):  # type: ignore[no-untyped-def]
        if len(spawns) == 0:
            proc = _FakeProcess(2001, ["STALL"])
        else:
            proc = _FakeProcess(2002, [sample_line])
        spawns.append(proc)
        return proc

    collector = MacmonCollector(
        read_timeout_s=0.05,
        restart_backoff_s=0.01,
        spawn_fn=fake_spawn,
    )

    frames: list[TelemetryFrame] = []
    async for frame in collector.stream():
        frames.append(frame)
        await collector.stop()
        break

    assert len(frames) == 1
    assert len(spawns) == 2
    assert spawns[0].terminated


def _dummy_frame(soc_power: float) -> TelemetryFrame:
    block = ComputeBlock(
        utilization_pct=10.0, freq_mhz=1000, power_watts=1.0, temp_c=45.0, tier="idle"
    )
    io = IoBusState(read_mb_s=0.0, write_mb_s=0.0, tier="idle")
    return TelemetryFrame(
        timestamp=datetime.now(timezone.utc),
        soc_power_watts=soc_power,
        e_cluster=block,
        p_cluster=block,
        gpu=block,
        ane_power_watts=0.0,
        ane_tier="idle",
        memory=MemoryState(
            used_gb=8.0,
            total_gb=16.0,
            swap_used_gb=0.0,
            pressure_pct=40.0,
            power_watts=0.2,
            tier="idle",
        ),
        ssd=io,
        network=io,
    )


@pytest.mark.asyncio
async def test_broadcaster_drop_oldest_backpressure() -> None:
    hub = TelemetryBroadcaster(client_queue_maxsize=2)
    async with hub.subscribe() as q:
        hub.publish(_dummy_frame(1.0))
        hub.publish(_dummy_frame(2.0))
        hub.publish(_dummy_frame(3.0))
        hub.publish(_dummy_frame(4.0))

        assert q.qsize() == 2
        f1 = q.get_nowait()
        f2 = q.get_nowait()
        assert f1.soc_power_watts == 3.0
        assert f2.soc_power_watts == 4.0


def test_detect_thermal_throttle() -> None:
    assert detect_thermal_throttle(92.0, 3204, 10.0, 396) is False
    assert detect_thermal_throttle(92.0, 2600, 10.0, 396) is True
    assert detect_thermal_throttle(30.0, 1200, 90.0, 1000) is True
    assert detect_thermal_throttle(40.0, 1200, 40.0, 700) is False


def test_process_sampler_caches_within_interval() -> None:
    calls = 0

    def fake_iter(_attrs: list[str]):  # type: ignore[no-untyped-def]
        nonlocal calls
        calls += 1
        return [
            SimpleNamespace(
                info={
                    "pid": 10,
                    "name": "python3",
                    "cpu_percent": 140.5,
                    "memory_info": SimpleNamespace(rss=4 * 1024 * 1024 * 1024),
                }
            ),
            SimpleNamespace(
                info={
                    "pid": 20,
                    "name": "WindowServer",
                    "cpu_percent": 12.0,
                    "memory_info": SimpleNamespace(rss=512 * 1024 * 1024),
                }
            ),
        ]

    times = iter([100.0, 101.0, 102.0, 104.0])
    sampler = ProcessSampler(
        limit=2,
        refresh_interval_s=3.0,
        iter_fn=fake_iter,
        clock_fn=lambda: next(times),
    )

    p1 = sampler.sample()
    assert len(p1) == 2
    assert p1[0].name == "python3"
    assert calls == 1

    # Within 3s interval -> returns cached result without calling iter_fn
    sampler.sample()
    sampler.sample()
    assert calls == 1

    # After 3s -> refreshes
    sampler.sample()
    assert calls == 2


@pytest.mark.asyncio
async def test_broadcaster_training_step_overlay_and_ttl() -> None:
    now = 100.0
    hub = TelemetryBroadcaster(training_ttl_s=10.0, clock_fn=lambda: now)
    step = TrainingStepMetrics(
        run_name="mlx-lora",
        step=5,
        data_load_ms=4.1,
        forward_backward_ms=65.2,
        optimizer_sync_ms=8.7,
        tokens_per_sec=44.0,
        loss=1.23,
        updated_at=datetime.now(timezone.utc),
    )
    hub.set_training_step(step)

    async with hub.subscribe() as q:
        hub.publish(_dummy_frame(15.0))
        f1 = q.get_nowait()
        assert f1.training_step is not None
        assert f1.training_step.run_name == "mlx-lora"
        assert f1.training_step.step == 5

        # Advance past 10s TTL -> training_step expires
        now = 111.0
        hub.publish(_dummy_frame(2.0))
        f2 = q.get_nowait()
        assert f2.training_step is None


def test_training_step_http_endpoint() -> None:
    hub = TelemetryBroadcaster()
    app = create_app(broadcaster=hub)
    client = TestClient(app)
    resp = client.post(
        "/api/training/step",
        json={
            "run_name": "test-run",
            "step": 42,
            "data_load_ms": 3.5,
            "forward_backward_ms": 58.2,
            "optimizer_sync_ms": 7.1,
            "tokens_per_sec": 48.5,
            "loss": 1.05,
        },
    )
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    active = hub.get_active_training_step()
    assert active is not None
    assert active.step == 42
    assert active.tokens_per_sec == 48.5
