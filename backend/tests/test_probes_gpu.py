import asyncio
from pathlib import Path
import pytest

from app.probes.amd_gpu import AmdGpuProbe
from app.probes.base import ProbeV1
from app.probes.nvidia_gpu import NvidiaGpuProbe, parse_nvidia_csv_line


def test_parse_nvidia_csv_line_extracts_gpu_and_vram():
    line = "0, NVIDIA GeForce RTX 4090, 88, 2520, 345.6, 71, 18432, 24576"
    idx, name, gpu_m, vram_m = parse_nvidia_csv_line(line)
    assert idx == 0
    assert name == "NVIDIA GeForce RTX 4090"
    assert gpu_m.utilization_pct == 88.0
    assert gpu_m.freq_mhz == 2520
    assert gpu_m.power_watts == 345.6
    assert gpu_m.temp_c == 71.0
    assert gpu_m.tier == "critical"
    assert vram_m.used_gb == pytest.approx(18.0, abs=0.05)
    assert vram_m.total_gb == pytest.approx(24.0, abs=0.05)
    assert vram_m.utilization_pct == 75.0


def test_parse_nvidia_csv_line_handles_na_fields():
    line = "1, Tesla T4, 42, [N/A], N/A, 55, 1024, 15360"
    idx, name, gpu_m, vram_m = parse_nvidia_csv_line(line)
    assert idx == 1
    assert name == "Tesla T4"
    assert gpu_m.utilization_pct == 42.0
    assert gpu_m.freq_mhz is None
    assert gpu_m.power_watts is None
    assert gpu_m.temp_c == 55.0
    assert vram_m.total_gb == pytest.approx(15.0, abs=0.05)


@pytest.mark.asyncio
async def test_nvidia_gpu_probe_discover_and_sample(monkeypatch):
    monkeypatch.setattr("shutil.which", lambda cmd: "/usr/bin/nvidia-smi")
    monkeypatch.setattr(
        "subprocess.check_output",
        lambda *args, **kwargs: "0, NVIDIA RTX 4090, 50, 2100, 220.0, 60, 12288, 24576\n",
    )

    probe = NvidiaGpuProbe()
    assert isinstance(probe, ProbeV1)
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert {n.id for n in disc.nodes} == {"gpu.0", "mem.vram.0"}

    sample = await probe.sample()
    assert sample.nodes["gpu.0"].utilization_pct == 50.0
    assert sample.nodes["mem.vram.0"].utilization_pct == 50.0


@pytest.mark.asyncio
async def test_amd_gpu_probe_reads_sysfs(tmp_path: Path):
    dev = tmp_path / "card0" / "device"
    dev.mkdir(parents=True)
    (dev / "vendor").write_text("0x1002\n")
    (dev / "gpu_busy_percent").write_text("67\n")
    (dev / "mem_info_vram_used").write_text(str(8 * 1024**3))
    (dev / "mem_info_vram_total").write_text(str(16 * 1024**3))
    hwmon = dev / "hwmon" / "hwmon0"
    hwmon.mkdir(parents=True)
    (hwmon / "temp1_input").write_text("62000\n")
    (hwmon / "power1_average").write_text("185000000\n")

    probe = AmdGpuProbe(drm_root=tmp_path)
    assert isinstance(probe, ProbeV1)
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert {n.id for n in disc.nodes} == {"gpu.0", "mem.vram.0"}

    sample = await probe.sample()
    assert sample.nodes["gpu.0"].utilization_pct == 67.0
    assert sample.nodes["gpu.0"].temp_c == 62.0
    assert sample.nodes["gpu.0"].power_watts == 185.0
    assert sample.nodes["mem.vram.0"].used_gb == 8.0
    assert sample.nodes["mem.vram.0"].total_gb == 16.0


@pytest.mark.asyncio
async def test_amd_gpu_probe_ignores_non_amd_vendors(tmp_path: Path):
    dev = tmp_path / "card0" / "device"
    dev.mkdir(parents=True)
    (dev / "vendor").write_text("0x8086\n")

    probe = AmdGpuProbe(drm_root=tmp_path)
    assert probe.is_supported() is False
    disc = await probe.discover()
    assert disc.nodes == []


@pytest.mark.asyncio
async def test_amd_gpu_probe_skips_unreadable_vendor_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    bad_dev = tmp_path / "card0" / "device"
    bad_dev.mkdir(parents=True)
    bad_vendor = bad_dev / "vendor"
    bad_vendor.write_text("0x1002\n")

    good_dev = tmp_path / "card1" / "device"
    good_dev.mkdir(parents=True)
    (good_dev / "vendor").write_text("0x1002\n")
    (good_dev / "gpu_busy_percent").write_text("55\n")

    orig_read_text = Path.read_text

    def guarded_read_text(self: Path, *args, **kwargs):  # type: ignore[no-untyped-def]
        if self == bad_vendor:
            raise PermissionError("permission denied")
        return orig_read_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", guarded_read_text)

    probe = AmdGpuProbe(drm_root=tmp_path)
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert [n.id for n in disc.nodes] == ["gpu.0"]
    sample = await probe.sample()
    assert sample.nodes["gpu.0"].utilization_pct == 55.0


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
        if item == "HOLD":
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
async def test_nvidia_gpu_probe_watch_loop_restarts_on_eof_and_timeout(
    monkeypatch: pytest.MonkeyPatch,
):
    spawns: list[_FakeProcess] = []

    async def fake_exec(*args, **kwargs):  # type: ignore[no-untyped-def]
        if len(spawns) == 0:
            proc = _FakeProcess([b"0, RTX 4090, 40, 2000, 180.0, 58, 8192, 24576\n", b""])
        elif len(spawns) == 1:
            proc = _FakeProcess(["STALL"])
        else:
            proc = _FakeProcess(
                [b"0, RTX 4090, 91, 2520, 340.0, 74, 20480, 24576\n", "HOLD"]
            )
        spawns.append(proc)
        return proc

    monkeypatch.setattr("asyncio.create_subprocess_exec", fake_exec)
    probe = NvidiaGpuProbe(read_timeout_s=0.05, restart_backoff_s=0.01)
    await probe.start()
    try:
        for _ in range(100):
            s = await probe.sample()
            if "gpu.0" in s.nodes and s.nodes["gpu.0"].utilization_pct == 91.0:
                break
            await asyncio.sleep(0.02)
        s = await probe.sample()
        assert len(spawns) >= 3
        assert s.nodes["gpu.0"].utilization_pct == 91.0
        assert spawns[0].terminated is True
        assert spawns[1].terminated is True
    finally:
        await probe.stop()


@pytest.mark.asyncio
async def test_nvidia_gpu_probe_terminate_proc_handles_process_lookup_error():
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

    probe = NvidiaGpuProbe()
    for fake in (_GoneOnTerminate(), _GoneOnKillAndWait(), _GoneOnSecondWait()):
        probe._proc = fake  # type: ignore[assignment]
        await probe._terminate_proc()
        assert probe._proc is None
