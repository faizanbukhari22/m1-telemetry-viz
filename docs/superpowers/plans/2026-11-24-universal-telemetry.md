# Universal Hardware Telemetry Visualizer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform `m1-telemetry-viz` into `silicon-viz` — a cross-platform, auto-detecting hardware telemetry visualizer where users can toggle all, a subset, or a single detected component to inspect live communication links, packaged as a single `uvx`-installable CLI with a zero-install GitHub Pages SIM demo.

**Architecture:** A plugin-based Python backend (`ProbeV1` + `DiscoveryOrchestrator`) probes OS-native hardware at startup to emit a versioned `TopologyManifest` (`schema_version: "1.0"`), then streams 1 Hz `TelemetrySnapshot` frames over `/ws/v1/telemetry` via a single-producer broadcaster. A pure-SVG React frontend runs a deterministic graph filter (direct + BFS bridged indirect edges) and 3-mode isometric layout (`hero`, `bridge`, `board`) that recalculates only on selection changes.

**Tech Stack:** Python 3.12+, FastAPI, Uvicorn, Pydantic v2, `psutil`, Hatchling, React 19, TypeScript 5.7, Vite 6, Tailwind CSS 4, Vitest, Pytest.

**Spec:** [docs/superpowers/specs/2026-11-24-universal-telemetry-design.md](../specs/2026-11-24-universal-telemetry-design.md)

## Global Constraints

- **Branch isolation:** All commits MUST stay on `feat/universal-telemetry` (`main` remains untouched).
- **Lean runtime budget:** `< 3%` host CPU, `< 50 MB` backend RSS, pure SVG + compositor-only CSS transitions (no WebGL/Three.js, no Electron, no database).
- **Lean dependencies:** Core backend depends only on `fastapi`, `uvicorn[standard]`, `pydantic`, `psutil`. Hardware probes use OS-native CLIs (`macmon`, `nvidia-smi`), sysfs, or `psutil`.
- **Strict versioning:** Every `TopologyManifest` and `TelemetrySnapshot` carries `schema_version: "1.0"`. API paths use `/api/v1/*` and `/ws/v1/telemetry` (with `/health`, `/api/training/step`, and `/ws/telemetry` aliased). Probes implement `ProbeV1` (`probe_api_version = 1`).
- **Accessibility & UX:** `>= 4.5:1` contrast, `2px` focus rings, non-color tier symbols (`● ◎ ▲ ◆`), `prefers-reduced-motion`, hidden-tab animation auto-pause, at least 1 component always selected.
- **Security default:** Default host `127.0.0.1`; non-loopback `--host` requires `--auth-token` for `POST /api/v1/training/step` (or disables it).

---

## File Map

### Backend (`m1-telemetry-viz/backend/`)
- Create: `app/contracts_v1.py` — `TopologyManifest`, `HardwareNode`, `BusEdge`, `TelemetrySnapshot`, `NodeMetrics`, `EdgeFlow`, `WsEnvelope` (`schema_version: "1.0"`).
- Create: `app/probes/__init__.py`
- Create: `app/probes/base.py` — `ProbeV1` Protocol, `ProbeDiscoveryResult`, `ProbeSample`, tier helpers.
- Create: `app/probes/host_cpu_mem.py` — `HostCpuMemProbe` (`psutil` CPU + RAM + Swap).
- Create: `app/probes/host_io.py` — `HostIoProbe` (`psutil` top 2 disks, top 2 NICs, 3s-cached top processes, monotonic clamping).
- Create: `app/probes/apple_silicon.py` — `AppleSiliconProbe` (`macmon pipe`, SKU-aware M1–M4 clock table, 5s watchdog).
- Create: `app/probes/nvidia_gpu.py` — `NvidiaGpuProbe` (`nvidia-smi` CSV stream, 1..N GPUs + VRAM, 5s watchdog).
- Create: `app/probes/amd_gpu.py` — `AmdGpuProbe` (Linux `/sys/class/drm/card*/device/` sysfs).
- Create: `app/orchestrator.py` — `DiscoveryOrchestrator` (parallel 2s discovery, `entry_points` plugin loading, unified/discrete edge inference, 1 Hz sampling).
- Create: `app/broadcaster_v1.py` — `UniversalBroadcaster` (single-producer fan-out, `maxsize=2` drop-oldest, 10s TTL `TrainingStepMetrics`).
- Create: `app/cli.py` — `silicon-viz` CLI entry point (`--port`, `--host`, `--auth-token`, `--no-open`, `--version`).
- Modify: `app/main.py` — mount `/api/v1/*`, `/ws/v1/telemetry`, legacy aliases, auth guard, bundled `app/static` serving.
- Modify: `pyproject.toml` — `hatchling` build backend, package `silicon-viz` `1.0.0`, `[project.scripts]`, static bundling.
- Tests: `tests/test_contracts_v1.py`, `tests/test_probes_host.py`, `tests/test_probes_apple.py`, `tests/test_probes_gpu.py`, `tests/test_orchestrator.py`, `tests/test_api_v1.py`, `tests/test_cli.py`.

### Frontend (`m1-telemetry-viz/frontend/`)
- Modify: `package.json` — add `vitest` devDependency and `"test": "vitest run"`.
- Create: `src/types/telemetryV1.ts` — TypeScript mirrors of V1 contracts + `VisibleGraph`, `LayoutResult`.
- Create: `src/layout/graphFilter.ts` — `computeVisibleGraph` (direct + BFS bridged indirect edges + layout mode).
- Create: `src/layout/isometricLayout.ts` — `computeIsometricLayout` (`hero`, `bridge`, `board`).
- Create: `src/simulator/profiles.ts` — 4 switchable simulated hardware profiles (`M1`, `M4 Max`, `Dual RTX 4090`, `Cloud 32-Core`).
- Create: `src/hooks/useUniversalTelemetry.ts` — `/api/v1/topology` + `/ws/v1/telemetry` + SIM auto-fallback + `selectedIds` (`localStorage` + URL `?nodes=`) + 60s history + anomalies.
- Create: `src/components/ComponentFilterBar.tsx` — `All`, smart presets, per-node toggle pills, Focus isolation.
- Create: `src/components/UniversalBoard.tsx` — Pure-SVG 3D Obsidian Silicon dynamic board (direct + dashed `via` bridged traces + Hero single-node view).
- Modify: `src/components/HudOverlay.tsx`, `src/components/InspectorDrawer.tsx`, `src/App.tsx` — wire universal telemetry, profile switcher, online demo banner.
- Tests: `src/layout/graphFilter.test.ts`, `src/layout/isometricLayout.test.ts`, `src/simulator/profiles.test.ts`.

### Packaging & CI (`m1-telemetry-viz/`)
- Create: `scripts/build_package.sh` — build frontend, copy `frontend/dist` to `backend/app/static`, build Python wheel.
- Create: `.github/workflows/ci.yml` — backend `pytest`, frontend `npm test && npm run build`, wheel smoke build.
- Create: `.github/workflows/pages.yml` — static `VITE_STATIC_DEMO=true` GitHub Pages deployment.

---

### Task 1: Versioned V1 Contracts & Probe Protocol (`ProbeV1`)

**Files:**
- Create: `backend/app/contracts_v1.py`
- Create: `backend/app/probes/__init__.py`
- Create: `backend/app/probes/base.py`
- Test: `backend/tests/test_contracts_v1.py`

**Interfaces:**
- Produces (`app/contracts_v1.py`): `SCHEMA_VERSION_V1 = "1.0"`, `LoadTier`, `NodeKind`, `VendorKind`, `NodeCapability`, `BusType`, `EdgeDirection`, `HostInfo`, `HardwareNode`, `BusEdge`, `TopologyManifest`, `NodeMetrics`, `EdgeFlow`, `TelemetrySnapshot`, `WsEnvelope` (re-exporting `ProcessSummary`, `TrainingStepMetrics` from `app.contracts`).
- Produces (`app/probes/base.py`): `ProbeDiscoveryResult`, `ProbeSample`, `ProbeV1`, `classify_tier(pct: float) -> LoadTier`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_contracts_v1.py`:

```python
from datetime import datetime, timezone
import pytest
from pydantic import ValidationError

from app.contracts_v1 import (
    BusEdge,
    EdgeFlow,
    HardwareNode,
    HostInfo,
    NodeMetrics,
    SCHEMA_VERSION_V1,
    TelemetrySnapshot,
    TopologyManifest,
    WsEnvelope,
)
from app.probes.base import classify_tier


def test_topology_manifest_defaults_schema_version():
    manifest = TopologyManifest(
        host=HostInfo(
            os="Darwin",
            arch="arm64",
            hostname="macbook",
            cpu_model="Apple M1",
            is_unified_memory=True,
        ),
        nodes=[
            HardwareNode(
                id="gpu.0",
                kind="gpu",
                label="Apple M1 GPU",
                vendor="apple",
                specs={"cores": 8, "peak_mhz": 1278},
                capabilities=["utilization", "freq", "power"],
            )
        ],
        edges=[],
    )
    assert manifest.schema_version == SCHEMA_VERSION_V1 == "1.0"
    assert manifest.nodes[0].id == "gpu.0"


def test_telemetry_snapshot_rejects_out_of_range_utilization():
    with pytest.raises(ValidationError):
        NodeMetrics(utilization_pct=150.0, tier="critical")


def test_ws_envelope_serializes_topology_and_snapshot():
    snap = TelemetrySnapshot(
        timestamp=datetime(2026, 11, 24, tzinfo=timezone.utc),
        nodes={"gpu.0": NodeMetrics(utilization_pct=42.5, tier="nominal")},
        edges={
            "edge.gpu0_uma": EdgeFlow(
                activity_pct=42.5, direction="bidirectional", tier="nominal"
            )
        },
    )
    env = WsEnvelope(type="snapshot", payload=snap)
    raw = env.model_dump_json()
    assert '"schema_version":"1.0"' in raw
    assert '"type":"snapshot"' in raw


def test_classify_tier_thresholds():
    assert classify_tier(0.0) == "idle"
    assert classify_tier(4.9) == "idle"
    assert classify_tier(5.0) == "nominal"
    assert classify_tier(64.9) == "nominal"
    assert classify_tier(65.0) == "elevated"
    assert classify_tier(85.0) == "critical"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_contracts_v1.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.contracts_v1'`

- [ ] **Step 3: Implement `backend/app/contracts_v1.py`, `backend/app/probes/__init__.py`, and `backend/app/probes/base.py`**

Create `backend/app/contracts_v1.py`:

```python
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.contracts import LoadTier, ProcessSummary, TrainingStepMetrics

SCHEMA_VERSION_V1: Literal["1.0"] = "1.0"

NodeKind = Literal["cpu", "gpu", "npu", "memory", "storage", "network"]
VendorKind = Literal["apple", "nvidia", "amd", "intel", "generic"]
NodeCapability = Literal[
    "utilization",
    "active_utilization",
    "freq",
    "power",
    "temp",
    "memory",
    "io",
]
BusType = Literal["uma", "dram", "pcie", "nvme", "network", "fabric"]
EdgeDirection = Literal["bidirectional", "src_to_dst", "dst_to_src"]


class HostInfo(BaseModel):
    model_config = ConfigDict(frozen=True)

    os: str
    arch: str
    hostname: str
    cpu_model: str
    is_unified_memory: bool = False


class HardwareNode(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(min_length=1)
    kind: NodeKind
    label: str = Field(min_length=1)
    vendor: VendorKind = "generic"
    specs: dict[str, str | int | float] = Field(default_factory=dict)
    capabilities: list[NodeCapability] = Field(default_factory=list)


class BusEdge(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str = Field(min_length=1)
    source: str = Field(min_length=1)
    target: str = Field(min_length=1)
    bus_type: BusType
    label: str = Field(min_length=1)


class TopologyManifest(BaseModel):
    model_config = ConfigDict(frozen=True)

    schema_version: Literal["1.0"] = SCHEMA_VERSION_V1
    host: HostInfo
    nodes: list[HardwareNode] = Field(default_factory=list)
    edges: list[BusEdge] = Field(default_factory=list)


class NodeMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    utilization_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    active_utilization_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    freq_mhz: int | None = Field(default=None, ge=0)
    power_watts: float | None = Field(default=None, ge=0.0)
    temp_c: float | None = Field(default=None, ge=0.0, le=130.0)
    used_gb: float | None = Field(default=None, ge=0.0)
    total_gb: float | None = Field(default=None, ge=0.0)
    swap_used_gb: float | None = Field(default=None, ge=0.0)
    read_mb_s: float | None = Field(default=None, ge=0.0)
    write_mb_s: float | None = Field(default=None, ge=0.0)
    tier: LoadTier = "idle"


class EdgeFlow(BaseModel):
    model_config = ConfigDict(frozen=True)

    activity_pct: float = Field(ge=0.0, le=100.0)
    throughput_mb_s: float | None = Field(default=None, ge=0.0)
    direction: EdgeDirection = "bidirectional"
    tier: LoadTier = "idle"


class TelemetrySnapshot(BaseModel):
    model_config = ConfigDict(frozen=True)

    schema_version: Literal["1.0"] = SCHEMA_VERSION_V1
    timestamp: datetime
    sys_power_watts: float | None = Field(default=None, ge=0.0)
    fan_rpm: int | None = Field(default=None, ge=0)
    thermal_throttle: bool = False
    nodes: dict[str, NodeMetrics] = Field(default_factory=dict)
    edges: dict[str, EdgeFlow] = Field(default_factory=dict)
    top_processes: list[ProcessSummary] = Field(default_factory=list)
    training_step: TrainingStepMetrics | None = None


class WsEnvelope(BaseModel):
    model_config = ConfigDict(frozen=True)

    type: Literal["topology", "snapshot"]
    payload: TopologyManifest | TelemetrySnapshot
```

Create `backend/app/probes/__init__.py` (empty file) and `backend/app/probes/base.py`:

```python
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Protocol, runtime_checkable

from app.contracts import LoadTier, ProcessSummary
from app.contracts_v1 import HardwareNode, NodeMetrics


def classify_tier(pct: float) -> LoadTier:
    if pct >= 85.0:
        return "critical"
    if pct >= 65.0:
        return "elevated"
    if pct >= 5.0:
        return "nominal"
    return "idle"


@dataclass(frozen=True)
class ProbeDiscoveryResult:
    nodes: list[HardwareNode] = field(default_factory=list)
    is_unified_memory: bool = False
    provides_cpu_mem: bool = False


@dataclass(frozen=True)
class ProbeSample:
    nodes: dict[str, NodeMetrics] = field(default_factory=dict)
    sys_power_watts: float | None = None
    fan_rpm: int | None = None
    thermal_throttle: bool = False
    top_processes: list[ProcessSummary] | None = None


@runtime_checkable
class ProbeV1(Protocol):
    probe_id: str
    probe_api_version: Literal[1]

    def is_supported(self) -> bool: ...
    async def discover(self) -> ProbeDiscoveryResult: ...
    async def start(self) -> None: ...
    async def sample(self) -> ProbeSample: ...
    async def stop(self) -> None: ...
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_contracts_v1.py -v`
Expected: `4 passed`

- [ ] **Step 5: Commit**

```bash
git add backend/app/contracts_v1.py backend/app/probes/__init__.py backend/app/probes/base.py backend/tests/test_contracts_v1.py
git commit -m "feat(v1): add versioned topology/snapshot contracts and ProbeV1 protocol"
```

---

### Task 2: Universal Host Probes (`HostCpuMemProbe` & `HostIoProbe`)

**Files:**
- Create: `backend/app/probes/host_cpu_mem.py`
- Create: `backend/app/probes/host_io.py`
- Test: `backend/tests/test_probes_host.py`

**Interfaces:**
- Consumes: `ProbeV1`, `ProbeDiscoveryResult`, `ProbeSample`, `classify_tier`, `HardwareNode`, `NodeMetrics`, `ProcessSummary`.
- Produces: `HostCpuMemProbe`, `HostIoProbe`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_probes_host.py`:

```python
from types import SimpleNamespace
import pytest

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
    assert probe.is_supported() is True
    disc = await probe.discover()
    ids = {n.id for n in disc.nodes}
    assert ids == {"cpu.0", "mem.ram"}

    snap = await probe.sample()
    assert snap.nodes["cpu.0"].utilization_pct == 37.5
    assert snap.nodes["cpu.0"].freq_mhz == 3400
    assert snap.nodes["mem.ram"].used_gb == 16.0
    assert snap.nodes["mem.ram"].total_gb == 32.0
    assert snap.nodes["mem.ram"].swap_used_gb == 1.0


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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_probes_host.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `backend/app/probes/host_cpu_mem.py` and `backend/app/probes/host_io.py`**

Create `backend/app/probes/host_cpu_mem.py`:

```python
from __future__ import annotations

import platform
from typing import Literal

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


class HostCpuMemProbe:
    probe_id: str = "host_cpu_mem"
    probe_api_version: Literal[1] = 1

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        model = platform.processor() or platform.machine() or "Host CPU"
        phys_cores = psutil.cpu_count(logical=False) or psutil.cpu_count(logical=True) or 1
        logical_cores = psutil.cpu_count(logical=True) or phys_cores
        freq = psutil.cpu_freq()
        vm = psutil.virtual_memory()

        cpu_caps: list[NodeCapability] = ["utilization"]
        cpu_specs: dict[str, str | int | float] = {
            "cores": phys_cores,
            "threads": logical_cores,
        }
        if freq is not None:
            cpu_caps.append("freq")
            if freq.max:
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
        freq = psutil.cpu_freq()
        freq_mhz = int(round(freq.current)) if freq is not None and freq.current else None

        vm = psutil.virtual_memory()
        swap = psutil.swap_memory()
        used_gb = round(vm.used / (1024**3), 2)
        total_gb = round(vm.total / (1024**3), 2)
        swap_gb = round(swap.used / (1024**3), 2)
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
```

Create `backend/app/probes/host_io.py`:

```python
from __future__ import annotations

import re
import time
from typing import Callable, Literal

import psutil

from app.collectors.processes import sample_top_processes
from app.contracts import ProcessSummary
from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

_MB = 1_000_000.0
_SLUG_RE = re.compile(r"[^a-zA-Z0-9_-]+")
_SKIP_NET_PREFIXES = ("lo", "utun", "awdl", "llw", "anpi", "bridge", "docker", "veth")


def _slug(name: str) -> str:
    return _SLUG_RE.sub("_", name).strip("_").lower() or "dev0"


class HostIoProbe:
    probe_id: str = "host_io"
    probe_api_version: Literal[1] = 1

    def __init__(
        self,
        max_disks: int = 2,
        max_nics: int = 2,
        clock_fn: Callable[[], float] = time.monotonic,
        process_sampler: Callable[[], list[ProcessSummary]] = sample_top_processes,
        process_ttl_s: float = 3.0,
    ) -> None:
        self._max_disks = max_disks
        self._max_nics = max_nics
        self._clock_fn = clock_fn
        self._process_sampler = process_sampler
        self._process_ttl_s = process_ttl_s

        self._disk_names: list[str] = []
        self._nic_names: list[str] = []
        self._prev_time: float | None = None
        self._prev_disks: dict[str, tuple[int, int]] = {}
        self._prev_nics: dict[str, tuple[int, int]] = {}
        self._last_proc_at: float | None = None
        self._cached_procs: list[ProcessSummary] = []

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        nodes: list[HardwareNode] = []
        self._prev_time = self._clock_fn()

        disks = psutil.disk_io_counters(perdisk=True) or {}
        sorted_disks = sorted(
            disks.items(),
            key=lambda kv: kv[1].read_bytes + kv[1].write_bytes,
            reverse=True,
        )[: self._max_disks]
        self._disk_names = [name for name, _ in sorted_disks]
        for name, counters in sorted_disks:
            self._prev_disks[name] = (counters.read_bytes, counters.write_bytes)
            nodes.append(
                HardwareNode(
                    id=f"storage.{_slug(name)}",
                    kind="storage",
                    label=f"Storage ({name})",
                    vendor="generic",
                    specs={"device": name},
                    capabilities=["io"],
                )
            )

        nics = psutil.net_io_counters(pernic=True) or {}
        filtered_nics = [
            (name, c)
            for name, c in nics.items()
            if not name.lower().startswith(_SKIP_NET_PREFIXES)
        ]
        if not filtered_nics:
            filtered_nics = list(nics.items())
        sorted_nics = sorted(
            filtered_nics,
            key=lambda kv: kv[1].bytes_recv + kv[1].bytes_sent,
            reverse=True,
        )[: self._max_nics]
        self._nic_names = [name for name, _ in sorted_nics]
        for name, counters in sorted_nics:
            self._prev_nics[name] = (counters.bytes_recv, counters.bytes_sent)
            nodes.append(
                HardwareNode(
                    id=f"net.{_slug(name)}",
                    kind="network",
                    label=f"Network ({name})",
                    vendor="generic",
                    specs={"interface": name},
                    capabilities=["io"],
                )
            )

        return ProbeDiscoveryResult(nodes=nodes)

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        now = self._clock_fn()
        dt = max(0.05, now - self._prev_time) if self._prev_time is not None else 1.0
        self._prev_time = now

        metrics: dict[str, NodeMetrics] = {}

        disks = psutil.disk_io_counters(perdisk=True) or {}
        for name in self._disk_names:
            c = disks.get(name)
            if c is None:
                continue
            prev_r, prev_w = self._prev_disks.get(name, (c.read_bytes, c.write_bytes))
            self._prev_disks[name] = (c.read_bytes, c.write_bytes)
            read_mb = max(0.0, (c.read_bytes - prev_r) / _MB / dt)
            write_mb = max(0.0, (c.write_bytes - prev_w) / _MB / dt)
            pct = min(100.0, ((read_mb + write_mb) / 500.0) * 100.0)
            metrics[f"storage.{_slug(name)}"] = NodeMetrics(
                read_mb_s=round(read_mb, 2),
                write_mb_s=round(write_mb, 2),
                tier=classify_tier(pct),
            )

        nics = psutil.net_io_counters(pernic=True) or {}
        for name in self._nic_names:
            c = nics.get(name)
            if c is None:
                continue
            prev_r, prev_w = self._prev_nics.get(name, (c.bytes_recv, c.bytes_sent))
            self._prev_nics[name] = (c.bytes_recv, c.bytes_sent)
            rx_mb = max(0.0, (c.bytes_recv - prev_r) / _MB / dt)
            tx_mb = max(0.0, (c.bytes_sent - prev_w) / _MB / dt)
            pct = min(100.0, ((rx_mb + tx_mb) / 100.0) * 100.0)
            metrics[f"net.{_slug(name)}"] = NodeMetrics(
                read_mb_s=round(rx_mb, 2),
                write_mb_s=round(tx_mb, 2),
                tier=classify_tier(pct),
            )

        if self._last_proc_at is None or (now - self._last_proc_at) >= self._process_ttl_s:
            self._cached_procs = self._process_sampler()
            self._last_proc_at = now

        return ProbeSample(nodes=metrics, top_processes=self._cached_procs)

    async def stop(self) -> None:
        return None
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_probes_host.py -v`
Expected: `2 passed`

- [ ] **Step 5: Commit**

```bash
git add backend/app/probes/host_cpu_mem.py backend/app/probes/host_io.py backend/tests/test_probes_host.py
git commit -m "feat(probes): add cross-platform HostCpuMemProbe and HostIoProbe"
```

---

### Task 3: Apple Silicon SKU-Aware Probe (`AppleSiliconProbe`)

**Files:**
- Create: `backend/app/probes/apple_silicon.py`
- Test: `backend/tests/test_probes_apple.py`

**Interfaces:**
- Consumes: `ProbeV1`, `ProbeDiscoveryResult`, `ProbeSample`, `classify_tier`, `HardwareNode`, `NodeMetrics`.
- Produces: `AppleSiliconProbe`, `APPLE_SILICON_CLOCKS`, `resolve_sku_clocks(chip_name: str) -> tuple[int, int, int]`, `parse_macmon_payload(raw: dict, clocks: tuple[int, int, int]) -> ProbeSample`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_probes_apple.py`:

```python
import pytest

from app.probes.apple_silicon import (
    AppleSiliconProbe,
    parse_macmon_payload,
    resolve_sku_clocks,
)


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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_probes_apple.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `backend/app/probes/apple_silicon.py`**

Create `backend/app/probes/apple_silicon.py`:

```python
from __future__ import annotations

import asyncio
import json
import logging
import platform
import shutil
import subprocess
from typing import Any, Literal

import psutil

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

logger = logging.getLogger(__name__)

# (E-cluster peak MHz, P-cluster peak MHz, GPU peak MHz)
APPLE_SILICON_CLOCKS: dict[str, tuple[int, int, int]] = {
    "M1": (2064, 3204, 1278),
    "M2": (2424, 3504, 1398),
    "M3": (2748, 4056, 1380),
    "M4": (2892, 4404, 1470),
}
_DEFAULT_APPLE_CLOCKS = (2500, 4000, 1500)


def resolve_sku_clocks(chip_name: str) -> tuple[int, int, int]:
    upper = chip_name.upper()
    for gen in ("M4", "M3", "M2", "M1"):
        if gen in upper:
            return APPLE_SILICON_CLOCKS[gen]
    return _DEFAULT_APPLE_CLOCKS


def _detect_apple_chip() -> str:
    try:
        out = subprocess.check_output(
            ["sysctl", "-n", "machdep.cpu.brand_string"],
            text=True,
            timeout=1.0,
        ).strip()
        if out:
            return out
    except Exception:
        pass
    return "Apple Silicon"


def _scaled_pct(freq_mhz: int, active_ratio: float, peak_mhz: int) -> float:
    active = max(0.0, min(1.0, active_ratio))
    effective_peak = max(peak_mhz, freq_mhz, 1)
    return round(max(0.0, min(100.0, (freq_mhz / effective_peak) * active * 100.0)), 1)


def parse_macmon_payload(
    raw: dict[str, Any], clocks: tuple[int, int, int]
) -> ProbeSample:
    e_peak, p_peak, g_peak = clocks

    e_freq, e_active = raw.get("ecpu_usage", [0, 0.0])
    p_freq, p_active = raw.get("pcpu_usage", [0, 0.0])
    g_freq, g_active = raw.get("gpu_usage", [0, 0.0])

    e_util = _scaled_pct(int(e_freq), float(e_active), e_peak)
    p_util = _scaled_pct(int(p_freq), float(p_active), p_peak)
    g_util = _scaled_pct(int(g_freq), float(g_active), g_peak)

    cpu_power = max(0.0, float(raw.get("cpu_power", 0.0)))
    gpu_power = max(0.0, float(raw.get("gpu_power", 0.0)))
    ane_power = max(0.0, float(raw.get("ane_power", 0.0)))
    ram_power = max(0.0, float(raw.get("ram_power", 0.0)))
    sys_power = raw.get("sys_power")
    sys_power_f = max(0.0, float(sys_power)) if sys_power is not None else None

    temp = raw.get("temp") or {}
    cpu_temp = temp.get("cpu_temp_avg")
    gpu_temp = temp.get("gpu_temp_avg")

    mem = raw.get("memory") or {}
    ram_used_gb = round(max(0.0, float(mem.get("ram_usage", 0.0))) / (1024**3), 2)
    ram_total_gb = round(max(1.0, float(mem.get("ram_total", 1024**3))) / (1024**3), 2)
    swap_used_gb = round(max(0.0, float(mem.get("swap_usage", 0.0))) / (1024**3), 2)
    mem_pct = round(min(100.0, (ram_used_gb / ram_total_gb) * 100.0), 1)

    ane_pct = round(min(100.0, (ane_power / 8.0) * 100.0), 1)
    throttle = bool(cpu_temp is not None and float(cpu_temp) >= 95.0)
    fan_rpm = raw.get("fan_rpm")

    return ProbeSample(
        nodes={
            "cpu.e_cluster": NodeMetrics(
                utilization_pct=e_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(e_active) * 100.0)), 1),
                freq_mhz=max(0, int(e_freq)),
                power_watts=round(cpu_power * 0.25, 2),
                temp_c=round(float(cpu_temp), 1) if cpu_temp is not None else None,
                tier=classify_tier(e_util),
            ),
            "cpu.p_cluster": NodeMetrics(
                utilization_pct=p_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(p_active) * 100.0)), 1),
                freq_mhz=max(0, int(p_freq)),
                power_watts=round(cpu_power * 0.75, 2),
                temp_c=round(float(cpu_temp), 1) if cpu_temp is not None else None,
                tier=classify_tier(p_util),
            ),
            "gpu.0": NodeMetrics(
                utilization_pct=g_util,
                active_utilization_pct=round(max(0.0, min(100.0, float(g_active) * 100.0)), 1),
                freq_mhz=max(0, int(g_freq)),
                power_watts=round(gpu_power, 2),
                temp_c=round(float(gpu_temp), 1) if gpu_temp is not None else None,
                tier=classify_tier(g_util),
            ),
            "npu.0": NodeMetrics(
                utilization_pct=ane_pct,
                power_watts=round(ane_power, 2),
                tier=classify_tier(ane_pct),
            ),
            "mem.uma": NodeMetrics(
                utilization_pct=mem_pct,
                used_gb=ram_used_gb,
                total_gb=ram_total_gb,
                swap_used_gb=swap_used_gb,
                power_watts=round(ram_power, 2),
                tier=classify_tier(mem_pct),
            ),
        },
        sys_power_watts=round(sys_power_f, 2) if sys_power_f is not None else None,
        fan_rpm=int(fan_rpm) if fan_rpm is not None and int(fan_rpm) >= 0 else None,
        thermal_throttle=throttle,
    )


class AppleSiliconProbe:
    probe_id: str = "apple_silicon"
    probe_api_version: Literal[1] = 1

    def __init__(self, interval_ms: int = 1000, read_timeout_s: float = 5.0) -> None:
        self._interval_ms = interval_ms
        self._read_timeout_s = read_timeout_s
        self._chip = "Apple Silicon"
        self._clocks = _DEFAULT_APPLE_CLOCKS
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[None] | None = None
        self._latest: ProbeSample = ProbeSample()

    def is_supported(self) -> bool:
        return (
            platform.system() == "Darwin"
            and platform.machine().lower() in ("arm64", "aarch64")
            and shutil.which("macmon") is not None
        )

    async def discover(self) -> ProbeDiscoveryResult:
        self._chip = _detect_apple_chip()
        self._clocks = resolve_sku_clocks(self._chip)
        e_peak, p_peak, g_peak = self._clocks
        ram_gb = round(psutil.virtual_memory().total / (1024**3))

        nodes = [
            HardwareNode(
                id="cpu.e_cluster",
                kind="cpu",
                label=f"{self._chip} E-Cluster",
                vendor="apple",
                specs={"peak_mhz": e_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="cpu.p_cluster",
                kind="cpu",
                label=f"{self._chip} P-Cluster",
                vendor="apple",
                specs={"peak_mhz": p_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="gpu.0",
                kind="gpu",
                label=f"{self._chip} GPU",
                vendor="apple",
                specs={"peak_mhz": g_peak},
                capabilities=["utilization", "active_utilization", "freq", "power", "temp"],
            ),
            HardwareNode(
                id="npu.0",
                kind="npu",
                label="Apple Neural Engine",
                vendor="apple",
                specs={},
                capabilities=["utilization", "power"],
            ),
            HardwareNode(
                id="mem.uma",
                kind="memory",
                label=f"Unified Memory ({ram_gb} GB)",
                vendor="apple",
                specs={"capacity_gb": ram_gb},
                capabilities=["utilization", "memory", "power"],
            ),
        ]
        return ProbeDiscoveryResult(
            nodes=nodes,
            is_unified_memory=True,
            provides_cpu_mem=True,
        )

    async def start(self) -> None:
        if self._reader_task is not None and not self._reader_task.done():
            return
        self._reader_task = asyncio.create_task(
            self._watch_loop(), name="apple-silicon-macmon"
        )

    async def _watch_loop(self) -> None:
        backoff = 1.0
        while True:
            try:
                self._proc = await asyncio.create_subprocess_exec(
                    "macmon",
                    "pipe",
                    "-i",
                    str(self._interval_ms),
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                assert self._proc.stdout is not None
                backoff = 1.0
                while True:
                    line = await asyncio.wait_for(
                        self._proc.stdout.readline(), timeout=self._read_timeout_s
                    )
                    if not line:
                        break
                    raw = json.loads(line.decode("utf-8", errors="ignore"))
                    self._latest = parse_macmon_payload(raw, self._clocks)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("macmon probe restarting after error: %s", exc)
            finally:
                await self._terminate_proc()
            await asyncio.sleep(backoff)
            backoff = min(15.0, backoff * 2.0)

    async def _terminate_proc(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            self._proc.terminate()
            try:
                await asyncio.wait_for(self._proc.wait(), timeout=1.5)
            except asyncio.TimeoutError:
                self._proc.kill()
        self._proc = None

    async def sample(self) -> ProbeSample:
        return self._latest

    async def stop(self) -> None:
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        await self._terminate_proc()
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_probes_apple.py -v`
Expected: `3 passed`

- [ ] **Step 5: Commit**

```bash
git add backend/app/probes/apple_silicon.py backend/tests/test_probes_apple.py
git commit -m "feat(probes): add SKU-aware AppleSiliconProbe for M1-M4"
```

---

### Task 4: NVIDIA & AMD GPU Probes (`NvidiaGpuProbe` & `AmdGpuProbe`)

**Files:**
- Create: `backend/app/probes/nvidia_gpu.py`
- Create: `backend/app/probes/amd_gpu.py`
- Test: `backend/tests/test_probes_gpu.py`

**Interfaces:**
- Consumes: `ProbeV1`, `ProbeDiscoveryResult`, `ProbeSample`, `classify_tier`, `HardwareNode`, `NodeMetrics`.
- Produces: `NvidiaGpuProbe`, `parse_nvidia_csv_line(line: str) -> tuple[int, str, NodeMetrics, NodeMetrics]`, `AmdGpuProbe`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_probes_gpu.py`:

```python
from pathlib import Path
import pytest

from app.probes.amd_gpu import AmdGpuProbe
from app.probes.nvidia_gpu import parse_nvidia_csv_line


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
    assert probe.is_supported() is True
    disc = await probe.discover()
    assert {n.id for n in disc.nodes} == {"gpu.0", "mem.vram.0"}

    sample = await probe.sample()
    assert sample.nodes["gpu.0"].utilization_pct == 67.0
    assert sample.nodes["gpu.0"].temp_c == 62.0
    assert sample.nodes["gpu.0"].power_watts == 185.0
    assert sample.nodes["mem.vram.0"].used_gb == 8.0
    assert sample.nodes["mem.vram.0"].total_gb == 16.0
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_probes_gpu.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `backend/app/probes/nvidia_gpu.py` and `backend/app/probes/amd_gpu.py`**

Create `backend/app/probes/nvidia_gpu.py`:

```python
from __future__ import annotations

import asyncio
import logging
import shutil
import subprocess
from typing import Literal

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.probes.base import ProbeDiscoveryResult, ProbeSample, classify_tier

logger = logging.getLogger(__name__)

_QUERY_FIELDS = (
    "index,name,utilization.gpu,clocks.gr,power.draw,temperature.gpu,"
    "memory.used,memory.total"
)


def _safe_float(val: str) -> float | None:
    cleaned = val.strip()
    if not cleaned or cleaned.upper() in ("N/A", "[N/A]", "NOT SUPPORTED"):
        return None
    return float(cleaned)


def parse_nvidia_csv_line(
    line: str,
) -> tuple[int, str, NodeMetrics, NodeMetrics]:
    parts = [p.strip() for p in line.split(",")]
    idx = int(parts[0])
    name = parts[1]
    util = _safe_float(parts[2]) or 0.0
    freq = _safe_float(parts[3])
    power = _safe_float(parts[4])
    temp = _safe_float(parts[5])
    mem_used_mib = _safe_float(parts[6]) or 0.0
    mem_total_mib = max(1.0, _safe_float(parts[7]) or 1.0)

    used_gb = round(mem_used_mib / 1024.0, 2)
    total_gb = round(mem_total_mib / 1024.0, 2)
    vram_pct = round(min(100.0, (mem_used_mib / mem_total_mib) * 100.0), 1)

    gpu_metrics = NodeMetrics(
        utilization_pct=round(max(0.0, min(100.0, util)), 1),
        freq_mhz=int(round(freq)) if freq is not None else None,
        power_watts=round(max(0.0, power), 2) if power is not None else None,
        temp_c=round(temp, 1) if temp is not None else None,
        tier=classify_tier(util),
    )
    vram_metrics = NodeMetrics(
        utilization_pct=vram_pct,
        used_gb=used_gb,
        total_gb=total_gb,
        tier=classify_tier(vram_pct),
    )
    return idx, name, gpu_metrics, vram_metrics


class NvidiaGpuProbe:
    probe_id: str = "nvidia_gpu"
    probe_api_version: Literal[1] = 1

    def __init__(self, read_timeout_s: float = 5.0) -> None:
        self._read_timeout_s = read_timeout_s
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[None] | None = None
        self._latest_nodes: dict[str, NodeMetrics] = {}

    def is_supported(self) -> bool:
        return shutil.which("nvidia-smi") is not None

    async def discover(self) -> ProbeDiscoveryResult:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                f"--query-gpu={_QUERY_FIELDS}",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=1.5,
        )
        nodes: list[HardwareNode] = []
        for raw_line in out.strip().splitlines():
            if not raw_line.strip():
                continue
            idx, name, gpu_m, vram_m = parse_nvidia_csv_line(raw_line)
            self._latest_nodes[f"gpu.{idx}"] = gpu_m
            self._latest_nodes[f"mem.vram.{idx}"] = vram_m
            nodes.append(
                HardwareNode(
                    id=f"gpu.{idx}",
                    kind="gpu",
                    label=name,
                    vendor="nvidia",
                    specs={"index": idx},
                    capabilities=["utilization", "freq", "power", "temp"],
                )
            )
            nodes.append(
                HardwareNode(
                    id=f"mem.vram.{idx}",
                    kind="memory",
                    label=f"GPU {idx} VRAM ({round(vram_m.total_gb or 0)} GB)",
                    vendor="nvidia",
                    specs={"capacity_gb": vram_m.total_gb or 0.0, "gpu_index": idx},
                    capabilities=["utilization", "memory"],
                )
            )
        return ProbeDiscoveryResult(nodes=nodes)

    async def start(self) -> None:
        if self._reader_task is not None and not self._reader_task.done():
            return
        self._reader_task = asyncio.create_task(
            self._watch_loop(), name="nvidia-smi-probe"
        )

    async def _watch_loop(self) -> None:
        backoff = 1.0
        while True:
            try:
                self._proc = await asyncio.create_subprocess_exec(
                    "nvidia-smi",
                    f"--query-gpu={_QUERY_FIELDS}",
                    "--format=csv,noheader,nounits",
                    "-l",
                    "1",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                assert self._proc.stdout is not None
                backoff = 1.0
                while True:
                    line = await asyncio.wait_for(
                        self._proc.stdout.readline(), timeout=self._read_timeout_s
                    )
                    if not line:
                        break
                    text = line.decode("utf-8", errors="ignore").strip()
                    if not text:
                        continue
                    idx, _, gpu_m, vram_m = parse_nvidia_csv_line(text)
                    self._latest_nodes[f"gpu.{idx}"] = gpu_m
                    self._latest_nodes[f"mem.vram.{idx}"] = vram_m
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("nvidia-smi probe restarting after error: %s", exc)
            finally:
                await self._terminate_proc()
            await asyncio.sleep(backoff)
            backoff = min(15.0, backoff * 2.0)

    async def _terminate_proc(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            self._proc.terminate()
            try:
                await asyncio.wait_for(self._proc.wait(), timeout=1.5)
            except asyncio.TimeoutError:
                self._proc.kill()
        self._proc = None

    async def sample(self) -> ProbeSample:
        return ProbeSample(nodes=dict(self._latest_nodes))

    async def stop(self) -> None:
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        await self._terminate_proc()
```

Create `backend/app/probes/amd_gpu.py`:

```python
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
        for card in sorted(self._drm_root.glob("card[0-9]*")):
            dev = card / "device"
            vendor_file = dev / "vendor"
            if vendor_file.is_file() and vendor_file.read_text().strip().lower() == _AMD_VENDOR_ID:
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
            busy = float(_read_int(dev / "gpu_busy_percent") or 0)
            temp_c: float | None = None
            power_w: float | None = None
            hwmon_dir = dev / "hwmon"
            if hwmon_dir.is_dir():
                for hm in sorted(hwmon_dir.glob("hwmon*")):
                    t = _read_int(hm / "temp1_input")
                    if t is not None:
                        temp_c = round(t / 1000.0, 1)
                    p = _read_int(hm / "power1_average")
                    if p is not None:
                        power_w = round(p / 1_000_000.0, 2)
                    break

            metrics[f"gpu.{idx}"] = NodeMetrics(
                utilization_pct=round(max(0.0, min(100.0, busy)), 1),
                temp_c=temp_c,
                power_watts=power_w,
                tier=classify_tier(busy),
            )

            used_b = _read_int(dev / "mem_info_vram_used")
            total_b = _read_int(dev / "mem_info_vram_total")
            if used_b is not None and total_b and total_b > 0:
                used_gb = round(used_b / (1024**3), 2)
                total_gb = round(total_b / (1024**3), 2)
                pct = round(min(100.0, (used_b / total_b) * 100.0), 1)
                metrics[f"mem.vram.{idx}"] = NodeMetrics(
                    utilization_pct=pct,
                    used_gb=used_gb,
                    total_gb=total_gb,
                    tier=classify_tier(pct),
                )
        return ProbeSample(nodes=metrics)

    async def stop(self) -> None:
        return None
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_probes_gpu.py -v`
Expected: `2 passed`

- [ ] **Step 5: Commit**

```bash
git add backend/app/probes/nvidia_gpu.py backend/app/probes/amd_gpu.py backend/tests/test_probes_gpu.py
git commit -m "feat(probes): add NvidiaGpuProbe and Linux sysfs AmdGpuProbe"
```

---

### Task 5: `DiscoveryOrchestrator` & `UniversalBroadcaster`

**Files:**
- Create: `backend/app/orchestrator.py`
- Create: `backend/app/broadcaster_v1.py`
- Test: `backend/tests/test_orchestrator.py`

**Interfaces:**
- Consumes: `ProbeV1`, `ProbeDiscoveryResult`, `ProbeSample`, `classify_tier`, `TopologyManifest`, `TelemetrySnapshot`, `BusEdge`, `EdgeFlow`, `TrainingStepMetrics`.
- Produces: `DiscoveryOrchestrator`, `infer_edges(nodes: list[HardwareNode], is_unified_memory: bool) -> list[BusEdge]`, `UniversalBroadcaster`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_orchestrator.py`:

```python
import asyncio
from typing import Literal
import pytest

from app.contracts_v1 import HardwareNode, NodeMetrics
from app.orchestrator import DiscoveryOrchestrator, infer_edges
from app.probes.base import ProbeDiscoveryResult, ProbeSample


class _FakeProbe:
    probe_api_version: Literal[1] = 1

    def __init__(self, pid: str, nodes: list[HardwareNode], fail: bool = False, delay: float = 0.0, unified: bool = False):
        self.probe_id = pid
        self._nodes = nodes
        self._fail = fail
        self._delay = delay
        self._unified = unified

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._fail:
            raise RuntimeError("boom")
        return ProbeDiscoveryResult(nodes=self._nodes, is_unified_memory=self._unified)

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        return ProbeSample(
            nodes={n.id: NodeMetrics(utilization_pct=50.0, tier="nominal") for n in self._nodes}
        )

    async def stop(self) -> None:
        return None


def test_infer_edges_discrete_vs_unified():
    discrete_nodes = [
        HardwareNode(id="cpu.0", kind="cpu", label="CPU"),
        HardwareNode(id="gpu.0", kind="gpu", label="RTX"),
        HardwareNode(id="mem.ram", kind="memory", label="RAM"),
        HardwareNode(id="mem.vram.0", kind="memory", label="VRAM", specs={"gpu_index": 0}),
        HardwareNode(id="storage.nvme0", kind="storage", label="NVMe"),
    ]
    edges = infer_edges(discrete_nodes, is_unified_memory=False)
    pairs = {(e.source, e.target, e.bus_type) for e in edges}
    assert ("cpu.0", "mem.ram", "dram") in pairs
    assert ("cpu.0", "gpu.0", "pcie") in pairs
    assert ("gpu.0", "mem.vram.0", "fabric") in pairs
    assert ("mem.ram", "storage.nvme0", "nvme") in pairs


@pytest.mark.asyncio
async def test_orchestrator_isolates_failing_and_slow_probes():
    good = _FakeProbe("good", [HardwareNode(id="cpu.0", kind="cpu", label="CPU")])
    bad = _FakeProbe("bad", [HardwareNode(id="gpu.0", kind="gpu", label="GPU")], fail=True)
    slow = _FakeProbe("slow", [HardwareNode(id="npu.0", kind="npu", label="NPU")], delay=1.0)

    orch = DiscoveryOrchestrator(probes=[good, bad, slow], discover_timeout_s=0.1)
    manifest = await orch.discover()
    assert [n.id for n in manifest.nodes] == ["cpu.0"]
    assert orch.active_probe_ids == ["good"]

    snap = await orch.sample_once()
    assert snap.nodes["cpu.0"].utilization_pct == 50.0
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_orchestrator.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `backend/app/orchestrator.py` and `backend/app/broadcaster_v1.py`**

Create `backend/app/orchestrator.py`:

```python
from __future__ import annotations

import asyncio
import importlib.metadata
import logging
import platform
import socket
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
                logger.warning("Skipping probe %s: unsupported probe_api_version", ep.name)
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
        supported = [p for p in self._candidate_probes if p.is_supported()]

        async def _run_one(probe: ProbeV1) -> tuple[ProbeV1, ProbeDiscoveryResult | None]:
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
                cpu_model=platform.processor() or platform.machine(),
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
                    throughput = round((dst.read_mb_s or 0.0) + (dst.write_mb_s or 0.0), 2)
                    activity = min(100.0, (throughput / (100.0 if edge.bus_type == "network" else 500.0)) * 100.0)
                else:
                    src_u = src.utilization_pct if src and src.utilization_pct is not None else 0.0
                    dst_u = dst.utilization_pct if dst and dst.utilization_pct is not None else 0.0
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
```

Create `backend/app/broadcaster_v1.py`:

```python
from __future__ import annotations

import asyncio
import logging
import time
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable

from app.contracts import TrainingStepMetrics
from app.contracts_v1 import TelemetrySnapshot, TopologyManifest
from app.orchestrator import DiscoveryOrchestrator

logger = logging.getLogger(__name__)

TRAINING_STEP_TTL_SECONDS = 10.0


class UniversalBroadcaster:
    """Single-producer fan-out broadcaster for v1 TopologyManifest + TelemetrySnapshot."""

    def __init__(
        self,
        orchestrator: DiscoveryOrchestrator | None = None,
        interval_s: float = 1.0,
        client_queue_maxsize: int = 2,
        training_ttl_s: float = TRAINING_STEP_TTL_SECONDS,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._orchestrator = orchestrator or DiscoveryOrchestrator()
        self._interval_s = interval_s
        self._client_queue_maxsize = client_queue_maxsize
        self._training_ttl_s = training_ttl_s
        self._clock_fn = clock_fn

        self._subscribers: set[asyncio.Queue[TelemetrySnapshot]] = set()
        self._producer_task: asyncio.Task[None] | None = None
        self._manifest: TopologyManifest | None = None
        self._latest_snapshot: TelemetrySnapshot | None = None
        self._frame_count = 0
        self._training_step: TrainingStepMetrics | None = None
        self._training_step_at: float | None = None

    @property
    def manifest(self) -> TopologyManifest | None:
        return self._manifest

    @property
    def active_probe_ids(self) -> list[str]:
        return self._orchestrator.active_probe_ids

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    @property
    def frame_count(self) -> int:
        return self._frame_count

    @property
    def latest_snapshot(self) -> TelemetrySnapshot | None:
        return self._latest_snapshot

    def set_training_step(self, metrics: TrainingStepMetrics) -> None:
        self._training_step = metrics
        self._training_step_at = self._clock_fn()

    def get_active_training_step(self) -> TrainingStepMetrics | None:
        if self._training_step is None or self._training_step_at is None:
            return None
        if (self._clock_fn() - self._training_step_at) > self._training_ttl_s:
            self._training_step = None
            self._training_step_at = None
            return None
        return self._training_step

    async def start(self) -> None:
        self._manifest = await self._orchestrator.discover()
        await self._orchestrator.start()
        if self._producer_task is None or self._producer_task.done():
            self._producer_task = asyncio.create_task(
                self._run_loop(), name="universal-telemetry-producer"
            )

    async def stop(self) -> None:
        if self._producer_task is not None:
            self._producer_task.cancel()
            try:
                await self._producer_task
            except asyncio.CancelledError:
                pass
            self._producer_task = None
        await self._orchestrator.stop()

    def publish(self, snap: TelemetrySnapshot) -> None:
        active_step = self.get_active_training_step()
        if active_step is not None and snap.training_step is None:
            snap = snap.model_copy(update={"training_step": active_step})

        self._latest_snapshot = snap
        self._frame_count += 1
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(snap)
            except asyncio.QueueFull:
                pass

    async def _run_loop(self) -> None:
        try:
            while True:
                t0 = self._clock_fn()
                snap = await self._orchestrator.sample_once()
                self.publish(snap)
                elapsed = self._clock_fn() - t0
                await asyncio.sleep(max(0.05, self._interval_s - elapsed))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Universal producer loop error: %s", exc)

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[TelemetrySnapshot]]:
        queue: asyncio.Queue[TelemetrySnapshot] = asyncio.Queue(
            maxsize=self._client_queue_maxsize
        )
        self._subscribers.add(queue)
        if self._latest_snapshot is not None:
            queue.put_nowait(self._latest_snapshot)
        try:
            yield queue
        finally:
            self._subscribers.discard(queue)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest tests/test_orchestrator.py -v`
Expected: `2 passed`

- [ ] **Step 5: Commit**

```bash
git add backend/app/orchestrator.py backend/app/broadcaster_v1.py backend/tests/test_orchestrator.py
git commit -m "feat(v1): add DiscoveryOrchestrator and UniversalBroadcaster"
```

---

### Task 6: Versioned FastAPI Routes (`/api/v1/*`, `/ws/v1/telemetry`) & Security

**Files:**
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_api_v1.py`

**Interfaces:**
- Consumes: `UniversalBroadcaster`, `WsEnvelope`, `SCHEMA_VERSION_V1`, `TrainingStepMetrics`.
- Produces: `create_app(broadcaster: UniversalBroadcaster | None = None, auth_token: str | None = None, require_auth_for_training: bool = False) -> FastAPI`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_api_v1.py`:

```python
from typing import Literal
from fastapi.testclient import TestClient

from app.broadcaster_v1 import UniversalBroadcaster
from app.contracts_v1 import HardwareNode, NodeMetrics
from app.main import create_app
from app.orchestrator import DiscoveryOrchestrator
from app.probes.base import ProbeDiscoveryResult, ProbeSample


class _StubProbe:
    probe_id = "stub"
    probe_api_version: Literal[1] = 1

    def is_supported(self) -> bool:
        return True

    async def discover(self) -> ProbeDiscoveryResult:
        return ProbeDiscoveryResult(
            nodes=[HardwareNode(id="cpu.0", kind="cpu", label="Stub CPU")]
        )

    async def start(self) -> None:
        return None

    async def sample(self) -> ProbeSample:
        return ProbeSample(
            nodes={"cpu.0": NodeMetrics(utilization_pct=25.0, tier="nominal")}
        )

    async def stop(self) -> None:
        return None


def _make_hub() -> UniversalBroadcaster:
    return UniversalBroadcaster(
        orchestrator=DiscoveryOrchestrator(probes=[_StubProbe()]),
        interval_s=0.05,
    )


def test_topology_health_and_ws_handshake():
    app = create_app(broadcaster=_make_hub())
    with TestClient(app) as client:
        topo = client.get("/api/v1/topology")
        assert topo.status_code == 200
        data = topo.json()
        assert data["schema_version"] == "1.0"
        assert data["nodes"][0]["id"] == "cpu.0"

        health = client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["active_probes"] == ["stub"]

        with client.websocket_connect("/ws/v1/telemetry") as ws:
            msg1 = ws.receive_json()
            assert msg1["type"] == "topology"
            msg2 = ws.receive_json()
            assert msg2["type"] == "snapshot"
            assert msg2["payload"]["nodes"]["cpu.0"]["utilization_pct"] == 25.0


def test_training_step_requires_bearer_token_when_enabled():
    app = create_app(
        broadcaster=_make_hub(),
        auth_token="secret-123",
        require_auth_for_training=True,
    )
    payload = {
        "run_name": "demo",
        "step": 1,
        "data_load_ms": 5.0,
        "forward_backward_ms": 20.0,
        "optimizer_sync_ms": 2.0,
    }
    with TestClient(app) as client:
        r_unauth = client.post("/api/v1/training/step", json=payload)
        assert r_unauth.status_code == 401
        r_ok = client.post(
            "/api/v1/training/step",
            json=payload,
            headers={"Authorization": "Bearer secret-123"},
        )
        assert r_ok.status_code == 200
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_api_v1.py -v`
Expected: FAIL with `TypeError` or `404` on `/api/v1/topology`

- [ ] **Step 3: Update `backend/app/main.py`**

Replace `backend/app/main.py`:

```python
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.broadcaster_v1 import TRAINING_STEP_TTL_SECONDS, UniversalBroadcaster
from app.contracts import TrainingStepMetrics
from app.contracts_v1 import SCHEMA_VERSION_V1, WsEnvelope

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

BUNDLED_STATIC = Path(__file__).resolve().parent / "static"
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class TrainingStepPayload(BaseModel):
    run_name: str = Field(min_length=1, max_length=120)
    step: int = Field(ge=0)
    data_load_ms: float = Field(ge=0.0)
    forward_backward_ms: float = Field(ge=0.0)
    optimizer_sync_ms: float = Field(ge=0.0)
    tokens_per_sec: float | None = Field(default=None, ge=0.0)
    loss: float | None = Field(default=None)


def create_app(
    broadcaster: UniversalBroadcaster | None = None,
    auth_token: str | None = None,
    require_auth_for_training: bool = False,
) -> FastAPI:
    hub = broadcaster or UniversalBroadcaster()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.broadcaster = hub
        await hub.start()
        logger.info("Silicon Viz backend started (probes=%s)", hub.active_probe_ids)
        try:
            yield
        finally:
            await hub.stop()
            logger.info("Silicon Viz backend stopped")

    app = FastAPI(
        title="Silicon Viz — Universal Hardware Telemetry",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8765",
            "http://127.0.0.1:8765",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def _health_payload() -> dict[str, object]:
        latest = hub.latest_snapshot
        return {
            "status": "ok",
            "schema_version": SCHEMA_VERSION_V1,
            "active_probes": hub.active_probe_ids,
            "subscribers": hub.subscriber_count,
            "frames_emitted": hub.frame_count,
            "training_hook_active": hub.get_active_training_step() is not None,
            "last_timestamp": latest.timestamp.isoformat() if latest else None,
        }

    @app.get("/api/v1/health")
    @app.get("/health")
    async def health() -> dict[str, object]:
        return _health_payload()

    @app.get("/api/v1/topology")
    async def get_topology() -> dict[str, object]:
        if hub.manifest is None:
            raise HTTPException(status_code=503, detail="Topology discovery pending")
        return hub.manifest.model_dump(mode="json")

    @app.post("/api/v1/training/step")
    @app.post("/api/training/step")
    async def ingest_training_step(
        payload: TrainingStepPayload,
        authorization: str | None = Header(default=None),
    ) -> dict[str, object]:
        if require_auth_for_training:
            if not auth_token:
                raise HTTPException(
                    status_code=403,
                    detail="Training step hook disabled on non-loopback host without --auth-token",
                )
            if authorization != f"Bearer {auth_token}":
                raise HTTPException(status_code=401, detail="Invalid bearer token")

        metrics = TrainingStepMetrics(
            run_name=payload.run_name,
            step=payload.step,
            data_load_ms=round(payload.data_load_ms, 2),
            forward_backward_ms=round(payload.forward_backward_ms, 2),
            optimizer_sync_ms=round(payload.optimizer_sync_ms, 2),
            tokens_per_sec=(
                round(payload.tokens_per_sec, 2)
                if payload.tokens_per_sec is not None
                else None
            ),
            loss=round(payload.loss, 4) if payload.loss is not None else None,
            updated_at=datetime.now(timezone.utc),
        )
        hub.set_training_step(metrics)
        return {"status": "ok", "ttl_seconds": TRAINING_STEP_TTL_SECONDS}

    async def _stream_ws(websocket: WebSocket) -> None:
        await websocket.accept()
        try:
            if hub.manifest is not None:
                topo_env = WsEnvelope(type="topology", payload=hub.manifest)
                await websocket.send_text(topo_env.model_dump_json())
            async with hub.subscribe() as queue:
                while True:
                    snap = await queue.get()
                    env = WsEnvelope(type="snapshot", payload=snap)
                    await websocket.send_text(env.model_dump_json())
        except WebSocketDisconnect:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("WebSocket closed with error: %s", exc)

    @app.websocket("/ws/v1/telemetry")
    async def telemetry_ws_v1(websocket: WebSocket) -> None:
        await _stream_ws(websocket)

    @app.websocket("/ws/telemetry")
    async def telemetry_ws_legacy(websocket: WebSocket) -> None:
        await _stream_ws(websocket)

    static_dir = BUNDLED_STATIC if BUNDLED_STATIC.is_dir() else FRONTEND_DIST
    if static_dir.is_dir():
        app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="static")

    return app


app = create_app()
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && uv run pytest -v`
Expected: All existing tests + `tests/test_api_v1.py` PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_api_v1.py
git commit -m "feat(api): expose /api/v1/topology, /ws/v1/telemetry, and non-loopback auth guard"
```

---

### Task 7: Frontend V1 Types, Graph Filter (Direct + Bridged BFS) & Isometric Layout Engine

**Files:**
- Modify: `frontend/package.json`
- Create: `frontend/src/types/telemetryV1.ts`
- Create: `frontend/src/layout/graphFilter.ts`
- Create: `frontend/src/layout/isometricLayout.ts`
- Test: `frontend/src/layout/graphFilter.test.ts`
- Test: `frontend/src/layout/isometricLayout.test.ts`

**Interfaces:**
- Produces (`telemetryV1.ts`): `TopologyManifest`, `HardwareNode`, `BusEdge`, `TelemetrySnapshot`, `NodeMetrics`, `EdgeFlow`, `VisibleEdge`, `LayoutMode`, `VisibleGraph`, `PositionedNode`, `LayoutResult`.
- Produces (`graphFilter.ts`): `computeVisibleGraph(manifest: TopologyManifest, selectedIds: ReadonlySet<string>): VisibleGraph`, `resolveEdgeFlow(edge: VisibleEdge, snapshot: TelemetrySnapshot | null): EdgeFlow`.
- Produces (`isometricLayout.ts`): `computeIsometricLayout(graph: VisibleGraph, width?: number, height?: number): LayoutResult`.

- [ ] **Step 1: Add `vitest` to `frontend/package.json` and install**

Add `"test": "vitest run"` to `scripts` and `"vitest": "^3.0.0"` to `devDependencies` in `frontend/package.json`, then run `cd frontend && npm install`.

- [ ] **Step 2: Write failing tests**

Create `frontend/src/layout/graphFilter.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { TopologyManifest } from "../types/telemetryV1";
import { computeVisibleGraph } from "./graphFilter";

const MANIFEST: TopologyManifest = {
  schema_version: "1.0",
  host: { os: "Darwin", arch: "arm64", hostname: "m1", cpu_model: "M1", is_unified_memory: true },
  nodes: [
    { id: "cpu.p", kind: "cpu", label: "P-Cluster", vendor: "apple", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.0", kind: "gpu", label: "GPU", vendor: "apple", specs: {}, capabilities: ["utilization"] },
    { id: "mem.uma", kind: "memory", label: "Unified Memory", vendor: "apple", specs: {}, capabilities: ["memory"] },
    { id: "storage.ssd", kind: "storage", label: "NVMe SSD", vendor: "generic", specs: {}, capabilities: ["io"] },
  ],
  edges: [
    { id: "e1", source: "cpu.p", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
    { id: "e2", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
    { id: "e3", source: "mem.uma", target: "storage.ssd", bus_type: "nvme", label: "NVMe I/O" },
  ],
};

describe("computeVisibleGraph", () => {
  it("enters hero mode with 0 edges when 1 node is selected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0"]));
    expect(g.layoutMode).toBe("hero");
    expect(g.nodes.map((n) => n.id)).toEqual(["gpu.0"]);
    expect(g.edges).toHaveLength(0);
  });

  it("creates a bridged indirect edge when intermediate node is unselected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0", "storage.ssd"]));
    expect(g.layoutMode).toBe("bridge");
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].kind).toBe("bridged");
    expect(g.edges[0].viaLabels).toEqual(["Unified Memory"]);
    expect(g.edges[0].underlyingEdgeIds).toEqual(["e2", "e3"]);
  });

  it("returns direct edges and board mode when all 4 nodes selected", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["cpu.p", "gpu.0", "mem.uma", "storage.ssd"]));
    expect(g.layoutMode).toBe("board");
    expect(g.edges.every((e) => e.kind === "direct")).toBe(true);
    expect(g.edges).toHaveLength(3);
  });
});
```

Create `frontend/src/layout/isometricLayout.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { TopologyManifest } from "../types/telemetryV1";
import { computeVisibleGraph } from "./graphFilter";
import { computeIsometricLayout } from "./isometricLayout";

const MANIFEST: TopologyManifest = {
  schema_version: "1.0",
  host: { os: "Linux", arch: "x86_64", hostname: "ai", cpu_model: "Ryzen", is_unified_memory: false },
  nodes: [
    { id: "cpu.0", kind: "cpu", label: "CPU", vendor: "amd", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.0", kind: "gpu", label: "RTX 0", vendor: "nvidia", specs: {}, capabilities: ["utilization"] },
    { id: "gpu.1", kind: "gpu", label: "RTX 1", vendor: "nvidia", specs: {}, capabilities: ["utilization"] },
    { id: "mem.ram", kind: "memory", label: "RAM", vendor: "generic", specs: {}, capabilities: ["memory"] },
    { id: "mem.vram.0", kind: "memory", label: "VRAM 0", vendor: "nvidia", specs: {}, capabilities: ["memory"] },
    { id: "storage.nvme0", kind: "storage", label: "NVMe", vendor: "generic", specs: {}, capabilities: ["io"] },
  ],
  edges: [],
};

describe("computeIsometricLayout", () => {
  it("centers single node in hero mode", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(["gpu.0"]));
    const layout = computeIsometricLayout(g, 1000, 620);
    expect(layout.nodes[0].x).toBe(500);
    expect(layout.nodes[0].y).toBe(290);
    expect(layout.nodes[0].scale).toBeGreaterThan(1);
  });

  it("places compute above memory above storage in board mode without overlapping", () => {
    const g = computeVisibleGraph(MANIFEST, new Set(MANIFEST.nodes.map((n) => n.id)));
    const layout = computeIsometricLayout(g, 1000, 620);
    const byId = Object.fromEntries(layout.nodes.map((n) => [n.node.id, n]));
    expect(byId["gpu.0"].y).toBeLessThan(byId["mem.ram"].y);
    expect(byId["mem.ram"].y).toBeLessThan(byId["storage.nvme0"].y);
    expect(byId["gpu.0"].x).not.toBe(byId["gpu.1"].x);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd frontend && npm test`
Expected: FAIL with missing modules

- [ ] **Step 4: Implement `telemetryV1.ts`, `graphFilter.ts`, and `isometricLayout.ts`**

Create `frontend/src/types/telemetryV1.ts`:

```ts
export type LoadTier = "idle" | "nominal" | "elevated" | "critical";
export type NodeKind = "cpu" | "gpu" | "npu" | "memory" | "storage" | "network";
export type VendorKind = "apple" | "nvidia" | "amd" | "intel" | "generic";
export type NodeCapability =
  | "utilization"
  | "active_utilization"
  | "freq"
  | "power"
  | "temp"
  | "memory"
  | "io";
export type BusType = "uma" | "dram" | "pcie" | "nvme" | "network" | "fabric";

export interface HostInfo {
  os: string;
  arch: string;
  hostname: string;
  cpu_model: string;
  is_unified_memory: boolean;
}

export interface HardwareNode {
  id: string;
  kind: NodeKind;
  label: string;
  vendor: VendorKind;
  specs: Record<string, string | number>;
  capabilities: NodeCapability[];
}

export interface BusEdge {
  id: string;
  source: string;
  target: string;
  bus_type: BusType;
  label: string;
}

export interface TopologyManifest {
  schema_version: "1.0";
  host: HostInfo;
  nodes: HardwareNode[];
  edges: BusEdge[];
}

export interface NodeMetrics {
  utilization_pct?: number | null;
  active_utilization_pct?: number | null;
  freq_mhz?: number | null;
  power_watts?: number | null;
  temp_c?: number | null;
  used_gb?: number | null;
  total_gb?: number | null;
  swap_used_gb?: number | null;
  read_mb_s?: number | null;
  write_mb_s?: number | null;
  tier: LoadTier;
}

export interface EdgeFlow {
  activity_pct: number;
  throughput_mb_s?: number | null;
  direction: "bidirectional" | "src_to_dst" | "dst_to_src";
  tier: LoadTier;
}

export interface ProcessSummary {
  pid: number;
  name: string;
  cpu_pct: number;
  memory_mb: number;
}

export interface TrainingStepMetrics {
  run_name: string;
  step: number;
  data_load_ms: number;
  forward_backward_ms: number;
  optimizer_sync_ms: number;
  tokens_per_sec?: number | null;
  loss?: number | null;
  updated_at: string;
}

export interface TelemetrySnapshot {
  schema_version: "1.0";
  timestamp: string;
  sys_power_watts?: number | null;
  fan_rpm?: number | null;
  thermal_throttle: boolean;
  nodes: Record<string, NodeMetrics>;
  edges: Record<string, EdgeFlow>;
  top_processes: ProcessSummary[];
  training_step?: TrainingStepMetrics | null;
}

export type WsEnvelope =
  | { type: "topology"; payload: TopologyManifest }
  | { type: "snapshot"; payload: TelemetrySnapshot };

export type LayoutMode = "hero" | "bridge" | "board";

export interface VisibleEdge {
  id: string;
  source: string;
  target: string;
  kind: "direct" | "bridged";
  label: string;
  viaLabels: string[];
  underlyingEdgeIds: string[];
}

export interface VisibleGraph {
  layoutMode: LayoutMode;
  nodes: HardwareNode[];
  edges: VisibleEdge[];
}

export interface PositionedNode {
  node: HardwareNode;
  x: number;
  y: number;
  scale: number;
}

export interface LayoutResult {
  layoutMode: LayoutMode;
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: VisibleEdge[];
}
```

Create `frontend/src/layout/graphFilter.ts`:

```ts
import type {
  EdgeFlow,
  LoadTier,
  TelemetrySnapshot,
  TopologyManifest,
  VisibleEdge,
  VisibleGraph,
} from "../types/telemetryV1";

const TIER_RANK: Record<LoadTier, number> = {
  idle: 0,
  nominal: 1,
  elevated: 2,
  critical: 3,
};

export function computeVisibleGraph(
  manifest: TopologyManifest,
  selectedIds: ReadonlySet<string>
): VisibleGraph {
  const nodes = manifest.nodes.filter((n) => selectedIds.has(n.id));
  const nodeById = new Map(manifest.nodes.map((n) => [n.id, n]));

  if (nodes.length <= 1) {
    return { layoutMode: "hero", nodes, edges: [] };
  }

  const layoutMode = nodes.length <= 3 ? "bridge" : "board";
  const directEdges: VisibleEdge[] = [];
  const connectedPairs = new Set<string>();

  const pairKey = (a: string, b: string) => (a < b ? `${a}::${b}` : `${b}::${a}`);

  for (const e of manifest.edges) {
    if (selectedIds.has(e.source) && selectedIds.has(e.target)) {
      directEdges.push({
        id: e.id,
        source: e.source,
        target: e.target,
        kind: "direct",
        label: e.label,
        viaLabels: [],
        underlyingEdgeIds: [e.id],
      });
      connectedPairs.add(pairKey(e.source, e.target));
    }
  }

  // Adjacency over full manifest for BFS bridging through unselected nodes
  const adj = new Map<string, Array<{ next: string; edgeId: string }>>();
  for (const e of manifest.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push({ next: e.target, edgeId: e.id });
    adj.get(e.target)!.push({ next: e.source, edgeId: e.id });
  }

  const bridgedEdges: VisibleEdge[] = [];
  const seenBridges = new Set<string>();

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const start = nodes[i].id;
      const goal = nodes[j].id;
      const key = pairKey(start, goal);
      if (connectedPairs.has(key) || seenBridges.has(key)) continue;

      // BFS traversing only unselected intermediate nodes
      const queue: Array<{ cur: string; via: string[]; edgeIds: string[] }> = [
        { cur: start, via: [], edgeIds: [] },
      ];
      const visited = new Set<string>([start]);
      let found: { via: string[]; edgeIds: string[] } | null = null;

      while (queue.length > 0 && !found) {
        const { cur, via, edgeIds } = queue.shift()!;
        for (const step of adj.get(cur) ?? []) {
          if (step.next === goal) {
            found = { via, edgeIds: [...edgeIds, step.edgeId] };
            break;
          }
          if (!visited.has(step.next) && !selectedIds.has(step.next)) {
            visited.add(step.next);
            queue.push({
              cur: step.next,
              via: [...via, step.next],
              edgeIds: [...edgeIds, step.edgeId],
            });
          }
        }
      }

      if (found && found.via.length > 0) {
        seenBridges.add(key);
        const viaLabels = found.via.map((id) => nodeById.get(id)?.label ?? id);
        bridgedEdges.push({
          id: `bridge.${start}__${goal}`,
          source: start,
          target: goal,
          kind: "bridged",
          label: `via ${viaLabels.join(" → ")}`,
          viaLabels,
          underlyingEdgeIds: found.edgeIds,
        });
      }
    }
  }

  return {
    layoutMode,
    nodes,
    edges: [...directEdges, ...bridgedEdges],
  };
}

export function resolveEdgeFlow(
  edge: VisibleEdge,
  snapshot: TelemetrySnapshot | null
): EdgeFlow {
  if (!snapshot) {
    return { activity_pct: 0, direction: "bidirectional", tier: "idle" };
  }
  const flows = edge.underlyingEdgeIds
    .map((id) => snapshot.edges[id])
    .filter((f): f is EdgeFlow => Boolean(f));

  if (flows.length === 0) {
    return { activity_pct: 0, direction: "bidirectional", tier: "idle" };
  }
  if (flows.length === 1) {
    return flows[0];
  }
  // Bottleneck: minimum activity across bridged hops
  const minActivity = Math.min(...flows.map((f) => f.activity_pct));
  const bottleneck = flows.reduce((acc, cur) =>
    TIER_RANK[cur.tier] < TIER_RANK[acc.tier] ? cur : acc
  );
  const throughput = flows.find((f) => f.throughput_mb_s != null)?.throughput_mb_s ?? null;
  return {
    activity_pct: minActivity,
    throughput_mb_s: throughput,
    direction: "bidirectional",
    tier: bottleneck.tier,
  };
}
```

Create `frontend/src/layout/isometricLayout.ts`:

```ts
import type {
  HardwareNode,
  LayoutResult,
  PositionedNode,
  VisibleGraph,
} from "../types/telemetryV1";

function tierIndex(node: HardwareNode): 0 | 1 | 2 {
  if (node.kind === "cpu" || node.kind === "gpu" || node.kind === "npu") return 0;
  if (node.kind === "memory") return 1;
  return 2;
}

export function computeIsometricLayout(
  graph: VisibleGraph,
  width = 1000,
  height = 620
): LayoutResult {
  const { layoutMode, nodes, edges } = graph;
  const positioned: PositionedNode[] = [];

  if (layoutMode === "hero" && nodes.length === 1) {
    positioned.push({
      node: nodes[0],
      x: width / 2,
      y: height / 2 - 20,
      scale: 1.35,
    });
    return { layoutMode, width, height, nodes: positioned, edges };
  }

  if (layoutMode === "bridge") {
    const count = nodes.length;
    const span = Math.min(width * 0.64, 560);
    const startX = width / 2 - span / 2;
    nodes.forEach((node, i) => {
      const x = count === 2 ? startX + i * span : startX + (i * span) / (count - 1);
      const y = count === 3 && i === 1 ? height * 0.36 : height * 0.56;
      positioned.push({ node, x: Math.round(x), y: Math.round(y), scale: 1.05 });
    });
    return { layoutMode, width, height, nodes: positioned, edges };
  }

  // 3-tier hierarchical isometric board
  const tiers: [HardwareNode[], HardwareNode[], HardwareNode[]] = [[], [], []];
  for (const n of nodes) {
    tiers[tierIndex(n)].push(n);
  }
  const activeTiers = tiers
    .map((items, idx) => ({ idx, items }))
    .filter((t) => t.items.length > 0);

  const yBand = activeTiers.length === 1 ? [height * 0.5] : activeTiers.length === 2 ? [height * 0.32, height * 0.68] : [height * 0.22, height * 0.52, height * 0.80];

  activeTiers.forEach((tier, rowIdx) => {
    const count = tier.items.length;
    const padX = Math.max(120, width * 0.14);
    const usableW = width - padX * 2;
    tier.items.forEach((node, colIdx) => {
      const x = count === 1 ? width / 2 : padX + (colIdx * usableW) / (count - 1);
      const isoJitter = count > 2 && colIdx % 2 === 1 ? 14 : 0;
      positioned.push({
        node,
        x: Math.round(x),
        y: Math.round(yBand[rowIdx] + isoJitter),
        scale: count >= 5 ? 0.86 : 0.96,
      });
    });
  });

  return { layoutMode, width, height, nodes: positioned, edges };
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd frontend && npm test`
Expected: All `graphFilter.test.ts` and `isometricLayout.test.ts` tests PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/types/telemetryV1.ts frontend/src/layout/
git commit -m "feat(frontend): add V1 types, BFS bridged graph filter, and deterministic isometric layout"
```

---

### Task 8: Online `SIM` Hardware Profiles & `useUniversalTelemetry` Hook

**Files:**
- Create: `frontend/src/simulator/profiles.ts`
- Create: `frontend/src/hooks/useUniversalTelemetry.ts`
- Test: `frontend/src/simulator/profiles.test.ts`

**Interfaces:**
- Produces (`profiles.ts`): `SimProfile`, `SIM_PROFILES` (4 profiles: `apple-m1`, `apple-m4-max`, `linux-dual-4090`, `cloud-cpu-32`), `generateProfileSnapshot(profileId: string, tick: number): TelemetrySnapshot`.
- Produces (`useUniversalTelemetry.ts`): `useUniversalTelemetry()` returning `{ manifest, snapshot, historyByNode, anomalies, clearAnomalies, mode, setMode, simProfileId, setSimProfileId, selectedIds, toggleNode, selectAll, soloNode, applyPreset, paused, togglePaused, isPageHidden, connectionStatus, isOnlineDemoFallback }`.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/simulator/profiles.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { SIM_PROFILES, generateProfileSnapshot } from "./profiles";

describe("SIM_PROFILES", () => {
  it("provides 4 distinct cross-platform hardware profiles with valid snapshots", () => {
    expect(SIM_PROFILES.map((p) => p.id)).toEqual([
      "apple-m1",
      "apple-m4-max",
      "linux-dual-4090",
      "cloud-cpu-32",
    ]);

    for (const profile of SIM_PROFILES) {
      const snap = generateProfileSnapshot(profile.id, 5);
      expect(snap.schema_version).toBe("1.0");
      for (const node of profile.manifest.nodes) {
        expect(snap.nodes[node.id]).toBeDefined();
      }
      for (const edge of profile.manifest.edges) {
        expect(snap.edges[edge.id]).toBeDefined();
      }
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npm test`
Expected: FAIL with missing `profiles.ts`

- [ ] **Step 3: Implement `frontend/src/simulator/profiles.ts` and `frontend/src/hooks/useUniversalTelemetry.ts`**

Create `frontend/src/simulator/profiles.ts`:

```ts
import type {
  EdgeFlow,
  LoadTier,
  NodeMetrics,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";

export interface SimProfile {
  id: string;
  name: string;
  subtitle: string;
  manifest: TopologyManifest;
}

function tier(pct: number): LoadTier {
  if (pct >= 85) return "critical";
  if (pct >= 65) return "elevated";
  if (pct >= 5) return "nominal";
  return "idle";
}

function wave(tick: number, base: number, amp: number, phase: number): number {
  return Math.max(0, Math.min(100, Math.round((base + Math.sin(tick * 0.45 + phase) * amp) * 10) / 10));
}

export const SIM_PROFILES: SimProfile[] = [
  {
    id: "apple-m1",
    name: "Apple M1 (16GB UMA)",
    subtitle: "Unified Memory · 4E/4P CPU · 8-Core GPU · ANE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Darwin", arch: "arm64", hostname: "m1-pro-sim", cpu_model: "Apple M1", is_unified_memory: true },
      nodes: [
        { id: "cpu.e_cluster", kind: "cpu", label: "M1 E-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 2064 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "cpu.p_cluster", kind: "cpu", label: "M1 P-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 3204 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "M1 8-Core GPU", vendor: "apple", specs: { cores: 8, peak_mhz: 1278 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "npu.0", kind: "npu", label: "Apple Neural Engine", vendor: "apple", specs: { cores: 16 }, capabilities: ["utilization", "power"] },
        { id: "mem.uma", kind: "memory", label: "Unified Memory (16 GB)", vendor: "apple", specs: { capacity_gb: 16 }, capabilities: ["utilization", "memory", "power"] },
        { id: "storage.nvme0", kind: "storage", label: "Apple Fabric NVMe", vendor: "apple", specs: {}, capabilities: ["io"] },
        { id: "net.en0", kind: "network", label: "Wi-Fi 6 (en0)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.ecpu_uma", source: "cpu.e_cluster", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.pcpu_uma", source: "cpu.p_cluster", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.gpu_uma", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.npu_uma", source: "npu.0", target: "mem.uma", bus_type: "uma", label: "Unified Fabric" },
        { id: "e.uma_ssd", source: "mem.uma", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.uma_net", source: "mem.uma", target: "net.en0", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
  {
    id: "apple-m4-max",
    name: "Apple M4 Max (64GB UMA)",
    subtitle: "Unified Memory · 4E/12P CPU · 40-Core GPU · ANE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Darwin", arch: "arm64", hostname: "m4-max-sim", cpu_model: "Apple M4 Max", is_unified_memory: true },
      nodes: [
        { id: "cpu.e_cluster", kind: "cpu", label: "M4 Max E-Cluster", vendor: "apple", specs: { cores: 4, peak_mhz: 2892 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "cpu.p_cluster", kind: "cpu", label: "M4 Max P-Cluster", vendor: "apple", specs: { cores: 12, peak_mhz: 4404 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "M4 Max 40-Core GPU", vendor: "apple", specs: { cores: 40, peak_mhz: 1470 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "npu.0", kind: "npu", label: "Neural Engine 16C", vendor: "apple", specs: { cores: 16 }, capabilities: ["utilization", "power"] },
        { id: "mem.uma", kind: "memory", label: "Unified Memory (64 GB)", vendor: "apple", specs: { capacity_gb: 64 }, capabilities: ["utilization", "memory", "power"] },
        { id: "storage.nvme0", kind: "storage", label: "NVMe SSD (2 TB)", vendor: "apple", specs: {}, capabilities: ["io"] },
        { id: "net.en0", kind: "network", label: "10GbE / Wi-Fi 6E", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.ecpu_uma", source: "cpu.e_cluster", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.pcpu_uma", source: "cpu.p_cluster", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.gpu_uma", source: "gpu.0", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.npu_uma", source: "npu.0", target: "mem.uma", bus_type: "uma", label: "546 GB/s Fabric" },
        { id: "e.uma_ssd", source: "mem.uma", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.uma_net", source: "mem.uma", target: "net.en0", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
  {
    id: "linux-dual-4090",
    name: "Linux AI Workstation (Dual RTX 4090)",
    subtitle: "Ryzen 16C · 2× RTX 4090 (48GB VRAM) · 128GB RAM",
    manifest: {
      schema_version: "1.0",
      host: { os: "Linux", arch: "x86_64", hostname: "ai-rig-01", cpu_model: "AMD Ryzen 9 7950X", is_unified_memory: false },
      nodes: [
        { id: "cpu.0", kind: "cpu", label: "Ryzen 9 7950X (16C)", vendor: "amd", specs: { cores: 16, peak_mhz: 5700 }, capabilities: ["utilization", "freq", "temp"] },
        { id: "gpu.0", kind: "gpu", label: "RTX 4090 #0", vendor: "nvidia", specs: { index: 0 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "gpu.1", kind: "gpu", label: "RTX 4090 #1", vendor: "nvidia", specs: { index: 1 }, capabilities: ["utilization", "freq", "power", "temp"] },
        { id: "mem.ram", kind: "memory", label: "System RAM (128 GB)", vendor: "generic", specs: { capacity_gb: 128 }, capabilities: ["utilization", "memory"] },
        { id: "mem.vram.0", kind: "memory", label: "GPU 0 VRAM (24 GB)", vendor: "nvidia", specs: { capacity_gb: 24, gpu_index: 0 }, capabilities: ["utilization", "memory"] },
        { id: "mem.vram.1", kind: "memory", label: "GPU 1 VRAM (24 GB)", vendor: "nvidia", specs: { capacity_gb: 24, gpu_index: 1 }, capabilities: ["utilization", "memory"] },
        { id: "storage.nvme0", kind: "storage", label: "Gen4 NVMe (nvme0n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "net.eth0", kind: "network", label: "10GbE (eth0)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.cpu_ram", source: "cpu.0", target: "mem.ram", bus_type: "dram", label: "DDR5 DRAM" },
        { id: "e.cpu_gpu0", source: "cpu.0", target: "gpu.0", bus_type: "pcie", label: "PCIe 4.0 x16" },
        { id: "e.cpu_gpu1", source: "cpu.0", target: "gpu.1", bus_type: "pcie", label: "PCIe 4.0 x16" },
        { id: "e.gpu0_vram0", source: "gpu.0", target: "mem.vram.0", bus_type: "fabric", label: "GDDR6X 1TB/s" },
        { id: "e.gpu1_vram1", source: "gpu.1", target: "mem.vram.1", bus_type: "fabric", label: "GDDR6X 1TB/s" },
        { id: "e.ram_ssd", source: "mem.ram", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_net", source: "mem.ram", target: "net.eth0", bus_type: "network", label: "10GbE I/O" },
      ],
    },
  },
  {
    id: "cloud-cpu-32",
    name: "Cloud Compute Node (32-Core)",
    subtitle: "32-Core CPU · 64GB RAM · Dual NVMe · 10GbE",
    manifest: {
      schema_version: "1.0",
      host: { os: "Linux", arch: "x86_64", hostname: "prod-worker-04", cpu_model: "AMD EPYC 9354", is_unified_memory: false },
      nodes: [
        { id: "cpu.0", kind: "cpu", label: "EPYC 32-Core CPU", vendor: "amd", specs: { cores: 32, peak_mhz: 3800 }, capabilities: ["utilization", "freq"] },
        { id: "mem.ram", kind: "memory", label: "System RAM (64 GB)", vendor: "generic", specs: { capacity_gb: 64 }, capabilities: ["utilization", "memory"] },
        { id: "storage.nvme0", kind: "storage", label: "NVMe Root (nvme0n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "storage.nvme1", kind: "storage", label: "NVMe Data (nvme1n1)", vendor: "generic", specs: {}, capabilities: ["io"] },
        { id: "net.ens3", kind: "network", label: "10GbE (ens3)", vendor: "generic", specs: {}, capabilities: ["io"] },
      ],
      edges: [
        { id: "e.cpu_ram", source: "cpu.0", target: "mem.ram", bus_type: "dram", label: "DRAM Bus" },
        { id: "e.ram_nvme0", source: "mem.ram", target: "storage.nvme0", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_nvme1", source: "mem.ram", target: "storage.nvme1", bus_type: "nvme", label: "NVMe I/O" },
        { id: "e.ram_net", source: "mem.ram", target: "net.ens3", bus_type: "network", label: "Network I/O" },
      ],
    },
  },
];

export function generateProfileSnapshot(profileId: string, tick: number): TelemetrySnapshot {
  const profile = SIM_PROFILES.find((p) => p.id === profileId) ?? SIM_PROFILES[0];
  const nodes: Record<string, NodeMetrics> = {};
  const edges: Record<string, EdgeFlow> = {};

  profile.manifest.nodes.forEach((node, idx) => {
    const phase = idx * 0.9;
    if (node.kind === "storage" || node.kind === "network") {
      const read = Math.round((node.kind === "storage" ? 180 : 32) * (0.4 + 0.6 * Math.abs(Math.sin(tick * 0.35 + phase))) * 10) / 10;
      const write = Math.round(read * 0.45 * 10) / 10;
      const act = Math.min(100, ((read + write) / (node.kind === "storage" ? 500 : 100)) * 100);
      nodes[node.id] = { read_mb_s: read, write_mb_s: write, tier: tier(act) };
    } else if (node.kind === "memory") {
      const cap = Number(node.specs.capacity_gb ?? 16);
      const pct = wave(tick, node.id.includes("vram") ? 78 : 62, 12, phase);
      nodes[node.id] = {
        utilization_pct: pct,
        used_gb: Math.round((cap * pct) / 10) / 10,
        total_gb: cap,
        swap_used_gb: node.id.includes("vram") ? null : 0.4,
        power_watts: node.capabilities.includes("power") ? 2.1 : null,
        tier: tier(pct),
      };
    } else {
      const base = node.kind === "gpu" ? 82 : node.kind === "npu" ? 38 : 54;
      const pct = wave(tick, base, 16, phase);
      const peak = Number(node.specs.peak_mhz ?? 2400);
      nodes[node.id] = {
        utilization_pct: pct,
        freq_mhz: node.capabilities.includes("freq") ? Math.round(peak * (0.45 + 0.55 * (pct / 100))) : null,
        power_watts: node.capabilities.includes("power") ? Math.round((node.vendor === "nvidia" ? 320 : 14) * (pct / 100) * 10) / 10 : null,
        temp_c: node.capabilities.includes("temp") ? Math.round((46 + pct * 0.34) * 10) / 10 : null,
        tier: tier(pct),
      };
    }
  });

  for (const edge of profile.manifest.edges) {
    const src = nodes[edge.source];
    const dst = nodes[edge.target];
    const throughput = dst?.read_mb_s != null ? Math.round(((dst.read_mb_s ?? 0) + (dst.write_mb_s ?? 0)) * 10) / 10 : null;
    const act = throughput != null
      ? Math.min(100, (throughput / (edge.bus_type === "network" ? 100 : 500)) * 100)
      : Math.max(src?.utilization_pct ?? 0, (dst?.utilization_pct ?? 0) * 0.5);
    edges[edge.id] = {
      activity_pct: Math.round(act * 10) / 10,
      throughput_mb_s: throughput,
      direction: "bidirectional",
      tier: tier(act),
    };
  }

  return {
    schema_version: "1.0",
    timestamp: new Date().toISOString(),
    sys_power_watts: profile.id === "linux-dual-4090" ? 685.0 : 29.4,
    fan_rpm: profile.id === "cloud-cpu-32" ? null : 2150,
    thermal_throttle: false,
    nodes,
    edges,
    top_processes: [
      { pid: 4102, name: "python3 (mlx/torch)", cpu_pct: 142.0, memory_mb: 8420 },
      { pid: 1844, name: "ollama-runner", cpu_pct: 36.5, memory_mb: 3120 },
    ],
    training_step: null,
  };
}
```

Create `frontend/src/hooks/useUniversalTelemetry.ts`:

```ts
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SIM_PROFILES, generateProfileSnapshot } from "../simulator/profiles";
import type {
  TelemetrySnapshot,
  TopologyManifest,
  WsEnvelope,
} from "../types/telemetryV1";

const STORAGE_KEY = "silicon_viz_selected_nodes_v1";
const HISTORY_LIMIT = 60;

export type TelemetryMode = "live" | "simulated";
export type ConnectionStatus = "connecting" | "connected" | "disconnected" | "simulated";

export interface AnomalyEvent {
  id: string;
  timestamp: string;
  nodeId: string;
  message: string;
}

function readInitialSelectedFromUrlOrStorage(): string[] | null {
  const params = new URLSearchParams(window.location.search);
  const urlNodes = params.get("nodes");
  if (urlNodes) {
    const parsed = urlNodes.split(",").map((s) => s.trim()).filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function useUniversalTelemetry() {
  const isStaticDemo = import.meta.env.VITE_STATIC_DEMO === "true";
  const [mode, setMode] = useState<TelemetryMode>(isStaticDemo ? "simulated" : "live");
  const [simProfileId, setSimProfileId] = useState<string>(SIM_PROFILES[0].id);
  const [manifest, setManifest] = useState<TopologyManifest>(SIM_PROFILES[0].manifest);
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(() =>
    generateProfileSnapshot(SIM_PROFILES[0].id, 0)
  );
  const [historyByNode, setHistoryByNode] = useState<Record<string, number[]>>({});
  const [anomalies, setAnomalies] = useState<AnomalyEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [isPageHidden, setIsPageHidden] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    isStaticDemo ? "simulated" : "connecting"
  );
  const [isOnlineDemoFallback, setIsOnlineDemoFallback] = useState(isStaticDemo);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const saved = readInitialSelectedFromUrlOrStorage();
    return new Set(saved ?? SIM_PROFILES[0].manifest.nodes.map((n) => n.id));
  });

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Keep selectedIds valid whenever manifest changes
  const reconcileSelection = useCallback((nextManifest: TopologyManifest) => {
    const validIds = new Set(nextManifest.nodes.map((n) => n.id));
    setSelectedIds((prev) => {
      const intersection = new Set([...prev].filter((id) => validIds.has(id)));
      return intersection.size > 0 ? intersection : validIds;
    });
  }, []);

  // Persist selection to localStorage and URL
  useEffect(() => {
    const list = [...selectedIds];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
    const url = new URL(window.location.href);
    if (list.length === manifest.nodes.length) {
      url.searchParams.delete("nodes");
    } else {
      url.searchParams.set("nodes", list.join(","));
    }
    window.history.replaceState({}, "", url.toString());
  }, [selectedIds, manifest.nodes.length]);

  useEffect(() => {
    const onVis = () => setIsPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const recordSnapshot = useCallback((snap: TelemetrySnapshot) => {
    if (pausedRef.current) return;
    setSnapshot(snap);
    setHistoryByNode((prev) => {
      const next = { ...prev };
      for (const [id, m] of Object.entries(snap.nodes)) {
        const val = m.utilization_pct ?? ((m.read_mb_s ?? 0) + (m.write_mb_s ?? 0));
        const arr = [...(next[id] ?? []), val];
        next[id] = arr.length > HISTORY_LIMIT ? arr.slice(-HISTORY_LIMIT) : arr;
      }
      return next;
    });
    for (const [id, m] of Object.entries(snap.nodes)) {
      if (m.tier === "critical") {
        setAnomalies((prev) => [
          {
            id: `${snap.timestamp}-${id}`,
            timestamp: snap.timestamp,
            nodeId: id,
            message: `${id} reached critical load (${m.utilization_pct ?? 0}%)`,
          },
          ...prev.slice(0, 29),
        ]);
      }
    }
  }, []);

  // Live mode: fetch /api/v1/topology + open /ws/v1/telemetry, auto-fallback to SIM if unreachable
  useEffect(() => {
    if (mode !== "live") return;
    let cancelled = false;
    let ws: WebSocket | null = null;

    setConnectionStatus("connecting");

    fetch("/api/v1/topology")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<TopologyManifest>;
      })
      .then((topo) => {
        if (cancelled) return;
        setManifest(topo);
        reconcileSelection(topo);
        setIsOnlineDemoFallback(false);

        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${window.location.host}/ws/v1/telemetry`);
        ws.onopen = () => setConnectionStatus("connected");
        ws.onclose = () => !cancelled && setConnectionStatus("disconnected");
        ws.onmessage = (ev) => {
          const env = JSON.parse(ev.data) as WsEnvelope;
          if (env.type === "topology") {
            setManifest(env.payload);
            reconcileSelection(env.payload);
          } else if (env.type === "snapshot") {
            recordSnapshot(env.payload);
          }
        };
      })
      .catch(() => {
        if (cancelled) return;
        setIsOnlineDemoFallback(true);
        setMode("simulated");
        setConnectionStatus("simulated");
      });

    return () => {
      cancelled = true;
      ws?.close();
    };
  }, [mode, reconcileSelection, recordSnapshot]);

  // Simulated mode tick loop
  useEffect(() => {
    if (mode !== "simulated") return;
    const profile = SIM_PROFILES.find((p) => p.id === simProfileId) ?? SIM_PROFILES[0];
    setManifest(profile.manifest);
    reconcileSelection(profile.manifest);
    setConnectionStatus("simulated");
    let tick = 0;
    recordSnapshot(generateProfileSnapshot(profile.id, tick));
    const timer = window.setInterval(() => {
      tick += 1;
      recordSnapshot(generateProfileSnapshot(profile.id, tick));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, simProfileId, reconcileSelection, recordSnapshot]);

  const toggleNode = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size <= 1) return prev; // Keep at least 1 component selected
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(manifest.nodes.map((n) => n.id)));
  }, [manifest.nodes]);

  const soloNode = useCallback((id: string) => {
    setSelectedIds(new Set([id]));
  }, []);

  const applyPreset = useCallback((ids: string[]) => {
    if (ids.length > 0) setSelectedIds(new Set(ids));
  }, []);

  const togglePaused = useCallback(() => setPaused((p) => !p), []);
  const clearAnomalies = useCallback(() => setAnomalies([]), []);

  return useMemo(
    () => ({
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
      setMode,
      simProfileId,
      setSimProfileId,
      selectedIds,
      toggleNode,
      selectAll,
      soloNode,
      applyPreset,
      paused,
      togglePaused,
      isPageHidden,
      connectionStatus,
      isOnlineDemoFallback,
    }),
    [
      manifest,
      snapshot,
      historyByNode,
      anomalies,
      clearAnomalies,
      mode,
      simProfileId,
      selectedIds,
      toggleNode,
      selectAll,
      soloNode,
      applyPreset,
      paused,
      togglePaused,
      isPageHidden,
      connectionStatus,
      isOnlineDemoFallback,
    ]
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd frontend && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/simulator/profiles.ts frontend/src/simulator/profiles.test.ts frontend/src/hooks/useUniversalTelemetry.ts
git commit -m "feat(frontend): add 4 SIM hardware profiles and useUniversalTelemetry hook"
```

---

### Task 9: Component Selector Bar, Dynamic `UniversalBoard` & App Integration

**Files:**
- Create: `frontend/src/components/ComponentFilterBar.tsx`
- Create: `frontend/src/components/UniversalBoard.tsx`
- Modify: `frontend/src/App.tsx`

**Interfaces:**
- Consumes: `useUniversalTelemetry`, `computeVisibleGraph`, `resolveEdgeFlow`, `computeIsometricLayout`, `SIM_PROFILES`.
- Produces: Full working universal dashboard supporting All / Subset / Single-Component Focus, bridged communication links, capability-aware gauges, and online SIM demo banner.

- [ ] **Step 1: Create `frontend/src/components/ComponentFilterBar.tsx`**

```tsx
import type { LoadTier, TelemetrySnapshot, TopologyManifest } from "../types/telemetryV1";

const TIER_SYMBOL: Record<LoadTier, string> = {
  idle: "●",
  nominal: "◎",
  elevated: "▲",
  critical: "◆",
};

const TIER_COLOR: Record<LoadTier, string> = {
  idle: "text-slate-400",
  nominal: "text-emerald-400",
  elevated: "text-amber-400",
  critical: "text-rose-400",
};

interface Props {
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  selectedIds: ReadonlySet<string>;
  onToggleNode: (id: string) => void;
  onSelectAll: () => void;
  onSoloNode: (id: string) => void;
  onApplyPreset: (ids: string[]) => void;
}

export function ComponentFilterBar({
  manifest,
  snapshot,
  selectedIds,
  onToggleNode,
  onSelectAll,
  onSoloNode,
  onApplyPreset,
}: Props) {
  const allSelected = selectedIds.size === manifest.nodes.length;

  const computeMemIds = manifest.nodes
    .filter((n) => n.kind === "cpu" || n.kind === "gpu" || n.kind === "memory")
    .map((n) => n.id);
  const gpuIds = manifest.nodes
    .filter((n) => n.kind === "gpu" || n.id.includes("vram") || n.id === "mem.uma" || n.kind === "cpu")
    .map((n) => n.id);
  const ioIds = manifest.nodes
    .filter((n) => n.kind === "memory" || n.kind === "storage" || n.kind === "network")
    .map((n) => n.id);
  const hasGpu = manifest.nodes.some((n) => n.kind === "gpu");

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 bg-[#0d1322]/90 px-4 py-2 text-xs">
      <span className="font-semibold uppercase tracking-wider text-slate-400">
        Components
      </span>

      <button
        type="button"
        onClick={onSelectAll}
        className={`rounded px-2 py-1 font-medium focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
          allSelected
            ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50"
            : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
        }`}
      >
        All ({manifest.nodes.length})
      </button>

      {computeMemIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(computeMemIds)}
          className="rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          Compute ↔ Memory
        </button>
      )}

      {hasGpu && gpuIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(gpuIds)}
          className="rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          GPU Pipeline
        </button>
      )}

      {ioIds.length >= 2 && (
        <button
          type="button"
          onClick={() => onApplyPreset(ioIds)}
          className="rounded bg-slate-800/60 px-2 py-1 text-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          I/O & Storage
        </button>
      )}

      <div className="mx-1 h-4 w-px bg-slate-700" />

      {manifest.nodes.map((node) => {
        const active = selectedIds.has(node.id);
        const tier = snapshot.nodes[node.id]?.tier ?? "idle";
        return (
          <div key={node.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => onToggleNode(node.id)}
              onDoubleClick={() => onSoloNode(node.id)}
              title="Click to toggle · Double-click to solo"
              aria-pressed={active}
              className={`rounded-l px-2 py-1 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                active
                  ? "bg-slate-800 text-slate-100 ring-1 ring-slate-600"
                  : "bg-slate-900/60 text-slate-500 hover:text-slate-300"
              }`}
            >
              <span className={`mr-1 ${TIER_COLOR[tier]}`}>{TIER_SYMBOL[tier]}</span>
              {node.label}
            </button>
            <button
              type="button"
              onClick={() => onSoloNode(node.id)}
              title={`Focus only ${node.label}`}
              aria-label={`Focus only ${node.label}`}
              className="rounded-r border-l border-slate-700 bg-slate-800/70 px-1.5 py-1 text-[10px] text-slate-400 hover:bg-cyan-500/20 hover:text-cyan-200 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              1×
            </button>
          </div>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Create `frontend/src/components/UniversalBoard.tsx`**

```tsx
import { useMemo } from "react";
import { computeVisibleGraph, resolveEdgeFlow } from "../layout/graphFilter";
import { computeIsometricLayout } from "../layout/isometricLayout";
import type {
  LoadTier,
  TelemetrySnapshot,
  TopologyManifest,
} from "../types/telemetryV1";

const TIER_STROKE: Record<LoadTier, string> = {
  idle: "#475569",
  nominal: "#34d399",
  elevated: "#fbbf24",
  critical: "#fb7185",
};

const TIER_SYMBOL: Record<LoadTier, string> = {
  idle: "●",
  nominal: "◎",
  elevated: "▲",
  critical: "◆",
};

interface Props {
  manifest: TopologyManifest;
  snapshot: TelemetrySnapshot;
  selectedIds: ReadonlySet<string>;
  inspectedId: string;
  historyByNode: Record<string, number[]>;
  onInspect: (id: string) => void;
}

export function UniversalBoard({
  manifest,
  snapshot,
  selectedIds,
  inspectedId,
  historyByNode,
  onInspect,
}: Props) {
  const layout = useMemo(() => {
    const graph = computeVisibleGraph(manifest, selectedIds);
    return computeIsometricLayout(graph, 1000, 620);
  }, [manifest, selectedIds]);

  const posById = useMemo(
    () => new Map(layout.nodes.map((p) => [p.node.id, p])),
    [layout.nodes]
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090d16]">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="h-full w-full select-none"
        role="img"
        aria-label="Universal Hardware Telemetry Board"
      >
        <defs>
          <linearGradient id="siliconTop" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
        </defs>

        {/* Communication Edges (Direct + Bridged Indirect) */}
        {layout.edges.map((edge) => {
          const src = posById.get(edge.source);
          const dst = posById.get(edge.target);
          if (!src || !dst) return null;
          const flow = resolveEdgeFlow(edge, snapshot);
          const stroke = TIER_STROKE[flow.tier];
          const midX = (src.x + dst.x) / 2;
          const midY = (src.y + dst.y) / 2;

          return (
            <g key={edge.id}>
              <line
                x1={src.x}
                y1={src.y}
                x2={dst.x}
                y2={dst.y}
                stroke={stroke}
                strokeWidth={edge.kind === "bridged" ? 2.5 : 3.5}
                strokeDasharray={edge.kind === "bridged" ? "8 6" : "10 6"}
                opacity={flow.tier === "idle" ? 0.35 : 0.9}
                className={flow.tier === "idle" ? "" : "telemetry-flow-line"}
              />
              <rect
                x={midX - 64}
                y={midY - 11}
                width={128}
                height={22}
                rx={6}
                fill="#0b1120"
                stroke={stroke}
                strokeWidth={1}
                opacity={0.92}
              />
              <text
                x={midX}
                y={midY + 4}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize={10}
                fontFamily="ui-monospace, monospace"
              >
                {flow.throughput_mb_s != null
                  ? `${flow.throughput_mb_s} MB/s`
                  : edge.label.slice(0, 20)}
              </text>
            </g>
          );
        })}

        {/* 3D Obsidian Silicon Component Blocks */}
        {layout.nodes.map(({ node, x, y, scale }) => {
          const m = snapshot.nodes[node.id];
          const tier = m?.tier ?? "idle";
          const accent = TIER_STROKE[tier];
          const isInspected = inspectedId === node.id;
          const w = 164 * scale;
          const h = 92 * scale;
          const depth = 14 * scale;

          const primaryVal =
            m?.utilization_pct != null
              ? `${m.utilization_pct}%`
              : m?.read_mb_s != null
              ? `${Math.round((m.read_mb_s + (m.write_mb_s ?? 0)) * 10) / 10} MB/s`
              : "—";

          const subParts: string[] = [];
          if (node.capabilities.includes("memory") && m?.used_gb != null && m?.total_gb != null) {
            subParts.push(`${m.used_gb}/${m.total_gb} GB`);
          }
          if (node.capabilities.includes("freq") && m?.freq_mhz != null) {
            subParts.push(`${m.freq_mhz} MHz`);
          }
          if (node.capabilities.includes("power") && m?.power_watts != null) {
            subParts.push(`${m.power_watts} W`);
          }
          if (node.capabilities.includes("temp") && m?.temp_c != null) {
            subParts.push(`${m.temp_c}°C`);
          }

          const hist = historyByNode[node.id] ?? [];

          return (
            <g
              key={node.id}
              transform={`translate(${x - w / 2}, ${y - h / 2})`}
              onClick={() => onInspect(node.id)}
              className="cursor-pointer focus:outline-none"
              tabIndex={0}
              role="button"
              aria-label={`${node.label}: ${primaryVal}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onInspect(node.id);
                }
              }}
            >
              {/* 3D Bevel Extrusion */}
              <rect
                x={0}
                y={depth}
                width={w}
                height={h}
                rx={12}
                fill="#020617"
                stroke="#1e293b"
                strokeWidth={1.5}
              />
              {/* Top Silicon Die */}
              <rect
                x={0}
                y={0}
                width={w}
                height={h}
                rx={12}
                fill="url(#siliconTop)"
                stroke={isInspected ? "#38bdf8" : accent}
                strokeWidth={isInspected ? 2.5 : 1.5}
              />
              <text
                x={12}
                y={22}
                fill="#cbd5e1"
                fontSize={11 * Math.min(1.15, scale)}
                fontWeight={600}
              >
                {TIER_SYMBOL[tier]} {node.label.slice(0, 22)}
              </text>
              <text
                x={12}
                y={52}
                fill="#f8fafc"
                fontSize={22 * Math.min(1.2, scale)}
                fontWeight={700}
                fontFamily="ui-monospace, monospace"
              >
                {primaryVal}
              </text>
              <text
                x={12}
                y={h - 12}
                fill="#94a3b8"
                fontSize={10}
                fontFamily="ui-monospace, monospace"
              >
                {subParts.slice(0, 3).join(" · ")}
              </text>

              {/* Hero Mode Inline 60s Sparkline */}
              {layout.layoutMode === "hero" && hist.length > 1 && (
                <g transform={`translate(0, ${h + depth + 24})`}>
                  <rect
                    x={0}
                    y={0}
                    width={w}
                    height={56}
                    rx={8}
                    fill="#0f172a"
                    stroke="#1e293b"
                  />
                  <polyline
                    fill="none"
                    stroke={accent}
                    strokeWidth={2}
                    points={hist
                      .map((v, i) => {
                        const px = 8 + (i / Math.max(1, hist.length - 1)) * (w - 16);
                        const py = 48 - (Math.min(100, v) / 100) * 40;
                        return `${px},${py}`;
                      })
                      .join(" ")}
                  />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
```

- [ ] **Step 3: Wire `frontend/src/App.tsx` to use `useUniversalTelemetry`, `ComponentFilterBar`, and `UniversalBoard`**

Update `frontend/src/App.tsx` so it renders:
1. Dismissible online demo banner when `isOnlineDemoFallback` is true (`Viewing simulated hardware · Run uvx silicon-viz to monitor your machine live`).
2. Top bar with `LIVE | SIM` toggle, simulated hardware profile `<select>` (when in `SIM` mode), `Pause` (`Space`), host info (`manifest.host.cpu_model`), system power / fan readout, and connection pill.
3. `<ComponentFilterBar />` for toggling All / Presets / Individual Components / `1×` Solo Focus.
4. `<UniversalBoard />` + compact right-hand Inspector panel showing selected node's capability metrics, 60s sparkline, Top Processes, and Anomaly Feed.

- [ ] **Step 4: Run tests and production build**

Run: `cd frontend && npm test && npm run build`
Expected: All tests PASS and `tsc -b && vite build` exits `0` with bundle `< 110 KB` gzipped.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ComponentFilterBar.tsx frontend/src/components/UniversalBoard.tsx frontend/src/App.tsx
git commit -m "feat(frontend): add ComponentFilterBar, dynamic UniversalBoard, and online SIM banner"
```

---

### Task 10: Single-Command CLI (`silicon-viz`), Wheel Bundling & GitHub Actions CI/Pages

**Files:**
- Create: `backend/app/cli.py`
- Modify: `backend/pyproject.toml`
- Create: `scripts/build_package.sh`
- Create: `.github/workflows/ci.yml`
- Create: `.github/workflows/pages.yml`
- Test: `backend/tests/test_cli.py`

**Interfaces:**
- Produces (`app/cli.py`): `parse_args(argv: list[str] | None = None) -> argparse.Namespace`, `main(argv: list[str] | None = None) -> None`.
- Produces (`pyproject.toml`): `silicon-viz = "app.cli:main"` script entry point.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/test_cli.py`:

```python
from app.cli import is_loopback_host, parse_args


def test_cli_defaults_to_loopback_port_8765():
    args = parse_args([])
    assert args.host == "127.0.0.1"
    assert args.port == 8765
    assert args.no_open is False
    assert args.auth_token is None
    assert is_loopback_host(args.host) is True
    assert is_loopback_host("0.0.0.0") is False


def test_cli_parses_custom_flags():
    args = parse_args(["--host", "0.0.0.0", "--port", "9000", "--no-open", "--auth-token", "tok"])
    assert args.host == "0.0.0.0"
    assert args.port == 9000
    assert args.no_open is True
    assert args.auth_token == "tok"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && uv run pytest tests/test_cli.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `backend/app/cli.py`, update `backend/pyproject.toml`, and add build/CI scripts**

Create `backend/app/cli.py`:

```python
from __future__ import annotations

import argparse
import platform
import shutil
import threading
import time
import webbrowser

import uvicorn

from app.main import create_app

VERSION = "1.0.0"


def is_loopback_host(host: str) -> bool:
    return host in ("127.0.0.1", "localhost", "::1")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="silicon-viz",
        description="Universal cross-platform hardware telemetry visualizer",
    )
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument(
        "--auth-token",
        default=None,
        help="Bearer token required for POST /api/v1/training/step on non-loopback hosts",
    )
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open browser")
    parser.add_argument("--version", action="version", version=f"silicon-viz {VERSION}")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    if (
        platform.system() == "Darwin"
        and platform.machine().lower() in ("arm64", "aarch64")
        and shutil.which("macmon") is None
    ):
        print(
            "Tip: install macmon via 'brew install macmon' for Apple Silicon GPU/ANE/power telemetry."
        )

    require_auth = not is_loopback_host(args.host)
    if require_auth and not args.auth_token:
        print(
            "Warning: bound to non-loopback host without --auth-token; "
            "POST /api/v1/training/step is disabled."
        )

    app = create_app(
        auth_token=args.auth_token,
        require_auth_for_training=require_auth,
    )

    url = f"http://{args.host}:{args.port}"
    if not args.no_open and is_loopback_host(args.host):
        def _open() -> None:
            time.sleep(0.8)
            webbrowser.open(url)
        threading.Thread(target=_open, daemon=True).start()

    print(f"Silicon Viz running at {url}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
```

Update `backend/pyproject.toml`:

```toml
[build-system]
requires = ["hatchling>=1.25.0"]
build-backend = "hatchling.build"

[project]
name = "silicon-viz"
version = "1.0.0"
description = "Universal low-overhead cross-platform hardware telemetry visualizer"
requires-python = ">=3.12"
dependencies = [
    "fastapi>=0.115.0",
    "uvicorn[standard]>=0.32.0",
    "pydantic>=2.9.0",
    "psutil>=6.1.0",
]

[project.scripts]
silicon-viz = "app.cli:main"

[dependency-groups]
dev = [
    "pytest>=8.3.0",
    "pytest-asyncio>=0.24.0",
    "httpx>=0.27.0",
]

[tool.hatch.build.targets.wheel]
packages = ["app"]

[tool.pytest.ini_options]
asyncio_mode = "auto"
asyncio_default_fixture_loop_scope = "function"
testpaths = ["tests"]
```

Create `scripts/build_package.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/frontend"
npm ci
npm run build

rm -rf "$ROOT_DIR/backend/app/static"
cp -R "$ROOT_DIR/frontend/dist" "$ROOT_DIR/backend/app/static"

cd "$ROOT_DIR/backend"
uv build
echo "Built wheel in $ROOT_DIR/backend/dist"
```

Create `.github/workflows/ci.yml`:

```yaml
name: CI
on:
  push:
    branches: ["feat/universal-telemetry", "main"]
  pull_request:

jobs:
  backend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
      - run: cd backend && uv sync && uv run pytest -v

  frontend:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - run: cd frontend && npm ci && npm test && npm run build
```

Create `.github/workflows/pages.yml`:

```yaml
name: Deploy Online SIM Demo
on:
  workflow_dispatch:
  push:
    branches: ["main"]

permissions:
  contents: read
  pages: write
  id-token: write

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - run: cd frontend && npm ci && VITE_STATIC_DEMO=true npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: frontend/dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [ ] **Step 4: Run full verification suite**

Run:
```bash
cd backend && uv run pytest -v
cd ../frontend && npm test && npm run build
```
Expected: All backend tests, frontend tests, and `vite build` PASS.

- [ ] **Step 5: Commit**

```bash
chmod +x scripts/build_package.sh
git add backend/app/cli.py backend/pyproject.toml backend/tests/test_cli.py scripts/build_package.sh .github/workflows/ci.yml .github/workflows/pages.yml
git commit -m "feat(packaging): add silicon-viz CLI, wheel bundler, and CI/Pages workflows"
```
