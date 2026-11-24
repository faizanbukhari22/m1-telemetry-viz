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
