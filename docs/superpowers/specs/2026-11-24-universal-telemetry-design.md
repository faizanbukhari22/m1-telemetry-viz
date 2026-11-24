# Universal Hardware Telemetry Visualizer — Design Specification

**Date:** 2026-11-24  
**Branch:** `feat/universal-telemetry` (isolated from `main`)  
**Target Release:** `v1.0.0` (Universal Cross-Platform Edition, CLI `silicon-viz`)  
**Status:** Draft for User Review

---

## 1. Goal & Non-Functional Requirements

Transform `m1-telemetry-viz` from an Apple M1-only dashboard into a **universal, cross-platform hardware telemetry visualizer** that:
1. **Auto-detects all available hardware components** on macOS (Apple Silicon M1–M4), Linux, and Windows (CPUs, hybrid CPU clusters, 1..N discrete or integrated GPUs, NPU/ANE, System RAM / Unified Memory / VRAM, Storage devices, Network interfaces).
2. **Lets users customize what they see**: select **all**, a **custom subset**, or **just one** component, dynamically rendering only the chosen components and the live data-flow/communication buses between them (including bridged indirect paths when intermediate components are deselected).
3. **Minimizes resource and dependency footprint**:
   - Runtime budget: `< 3%` host CPU, `< 50 MB` backend RSS, near-zero browser GPU overhead (pure SVG + compositor-only CSS transitions, no WebGL/Three.js, no Electron, no database).
   - Zero unnecessary OS dependencies: hardware probes use OS-native CLIs, sysfs, or `psutil` and are lazy-loaded; unused probes are discarded after startup discovery.
4. **Supports clean long-term maintenance via strict versioning**:
   - Versioned REST/WebSocket paths (`/api/v1/...`, `/ws/v1/telemetry`).
   - Explicit `schema_version` field (`"1.0"`) in every manifest and telemetry payload.
   - Versioned `ProbeV1` plugin protocol with Python `entry_points` (`silicon_viz.probes`) for drop-in third-party or future hardware integrations.
5. **Makes online discovery and local installation effortless**:
   - Single Python CLI package (`silicon-viz`) bundling pre-built `frontend/dist` (installable via `uvx` / `pipx` on any OS, plus optional Homebrew Tap on macOS).
   - Zero-install online demo hosted on GitHub Pages (auto-defaults to `SIM` mode with 4 switchable hardware profiles when no local backend is reachable).

---

## 2. Tech Stack & Dependency Budget

| Layer | Technology | Rationale |
|---|---|---|
| **Backend Core** | Python `>=3.12`, `fastapi`, `uvicorn[standard]`, `pydantic`, `psutil` | Proven `~0.6%` steady-state CPU; single-producer async broadcaster. |
| **Hardware Probes** | Lazy-loaded, zero-extra-dep probes (`macmon` CLI, `nvidia-smi` CLI, Linux `/sys/class/drm` sysfs, `psutil`) | No OS installs vendor SDKs or drivers it does not have. Optional future heavy probes live under `[project.optional-dependencies]`. |
| **Frontend** | React 19 + TypeScript + Vite, Pure SVG + CSS | `~85–105 KB` gzipped SPA; compositor-only CSS animations (`opacity`, `stroke-dashoffset`). |
| **Packaging** | `hatchling` wheel with bundled `frontend/dist` + `[project.scripts]` (`silicon-viz`) | End users require zero Node.js or git clone. |
| **Backward Compatibility** | Legacy `/ws/telemetry` and `/api/training/step` remain aliased to v1 handlers during `v1.x` | Existing v0.2.0 training hooks (`examples/training_hook.py`) continue working unchanged. |

---

## 3. Versioning & Extensibility Architecture

### 3.1 API & Schema Versioning
- **HTTP Endpoints:**
  - `GET /api/v1/topology` → returns `TopologyManifest` (`schema_version: "1.0"`).
  - `GET /api/v1/health` (and `/health` alias) → returns broadcaster status, active probe IDs, subscriber count, and `schema_version`.
  - `POST /api/v1/training/step` (and `/api/training/step` alias) → ingests external MLX/PyTorch/CUDA training step timings (10s TTL).
- **WebSocket Stream:**
  - `WS /ws/v1/telemetry` (and `/ws/telemetry` alias) → pushes `TopologyManifest` once on connect (wrapped as `{"type": "topology", "payload": ...}`), followed by 1 Hz `{"type": "snapshot", "payload": TelemetrySnapshot}` frames.
- **Schema Evolution Rules:**
  - Additive optional fields bump minor version (`"1.0"` → `"1.1"`).
  - Breaking field removals or structural renames bump major version (`"2.0"`) under `/api/v2/...` and `/ws/v2/...`.

### 3.2 Versioned Probe Interface (`ProbeV1`)
All hardware collectors live under `backend/app/probes/` and implement `ProbeV1`:

```python
class ProbeV1(Protocol):
    probe_id: str
    probe_api_version: Literal[1]

    def is_supported(self) -> bool: ...
    async def discover(self) -> ProbeDiscoveryResult: ...
    async def start(self) -> None: ...
    async def sample(self) -> ProbeSample: ...
    async def stop(self) -> None: ...
```

- **External Plugin Discovery:** `DiscoveryOrchestrator` loads built-in probes first, then discovers installed third-party packages advertising `importlib.metadata.entry_points(group="silicon_viz.probes")`. Any plugin with an incompatible `probe_api_version` is skipped with a clear log warning.
- **Zero-Idle-Cost Rule:** Probes returning `is_supported() == False` or empty `discover()` results are never started and are dropped from the active list.

---

## 4. Hardware Discovery & Versioned Data Contracts

### 4.1 Built-in Probes (`ProbeV1`)

| Probe Module | Supported OS / Arch | Detected Nodes | Runtime Mechanism |
|---|---|---|---|
| `apple_silicon.py` (`AppleSiliconProbe`) | macOS `arm64` (when `macmon` is on `PATH`) | `cpu.e_cluster`, `cpu.p_cluster`, `gpu.0`, `npu.0`, `mem.uma` + system power/fan/thermal | Single `macmon pipe -i 1000` subprocess with 5s stdout watchdog; SKU-aware peak clock lookup (`sysctl hw.chip` / chip name table for M1, M2, M3, M4 + Pro/Max/Ultra fallback to observed max). |
| `nvidia_gpu.py` (`NvidiaGpuProbe`) | Linux / Windows (when `nvidia-smi` is on `PATH`) | `gpu.0..N`, `mem.vram.0..N` | Single `nvidia-smi --query-gpu=index,name,utilization.gpu,clocks.gr,power.draw,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits -l 1` subprocess with 5s watchdog. |
| `amd_gpu.py` (`AmdGpuProbe`) | Linux (when `/sys/class/drm/card*/device/vendor` == `0x1002`) | `gpu.0..N`, `mem.vram.0..N` | Direct non-blocking sysfs file reads (`gpu_busy_percent`, `mem_info_vram_used`, `mem_info_vram_total`, hwmon temp/power). |
| `host_cpu_mem.py` (`HostCpuMemProbe`) | All OS (active for CPU/RAM whenever `AppleSiliconProbe` is not providing them) | `cpu.0`, `mem.ram` | `psutil.cpu_percent`, `psutil.cpu_freq`, `psutil.virtual_memory`, `psutil.swap_memory`. |
| `host_io.py` (`HostIoProbe`) | All OS | `storage.<dev>` (primary/top active disks, max 2), `net.<iface>` (active NICs, max 2), plus 3s-cached `top_processes` | `psutil.disk_io_counters(perdisk=True)` and `psutil.net_io_counters(pernic=True)` with monotonic delta clamping (`max(0.0, delta)`). |

### 4.2 `TopologyManifest` (`schema_version: "1.0"`)
Immutable Pydantic v2 model emitted once at startup (and on WS connect):

- `schema_version: Literal["1.0"]`
- `host`: `{ os: str, arch: str, hostname: str, cpu_model: str, is_unified_memory: bool }`
- `nodes: list[HardwareNode]`
  - `id: str` (e.g., `"cpu.p_cluster"`, `"gpu.0"`, `"mem.vram.0"`, `"storage.nvme0"`, `"net.en0"`)
  - `kind: Literal["cpu", "gpu", "npu", "memory", "storage", "network"]`
  - `label: str` (human-readable display title)
  - `vendor: Literal["apple", "nvidia", "amd", "intel", "generic"]`
  - `specs: dict[str, str | int | float]` (e.g., `cores`, `capacity_gb`, `peak_mhz`)
  - `capabilities: list[Literal["utilization", "active_utilization", "freq", "power", "temp", "memory", "io"]]`
- `edges: list[BusEdge]`
  - `id: str` (e.g., `"edge.gpu0_vram0"`)
  - `source: str` (node `id`)
  - `target: str` (node `id`)
  - `bus_type: Literal["uma", "dram", "pcie", "nvme", "network", "fabric"]`
  - `label: str` (e.g., `"Unified Fabric"`, `"PCIe Bus"`, `"VRAM Bus"`, `"NVMe I/O"`)

**Edge Auto-Inference Rules (in `DiscoveryOrchestrator`):**
- **Unified Memory (`is_unified_memory == True`):** Connect every `cpu`, `gpu`, and `npu` node to `mem.uma` (`bus_type="uma"`). Connect `mem.uma` to every `storage` (`nvme`) and `network` (`network`) node.
- **Discrete Memory (`is_unified_memory == False`):** Connect every `cpu` node to `mem.ram` (`dram`), every `gpu.i` to `mem.vram.i` (`fabric`) and to `cpu.0` (`pcie`), and `mem.ram` to every `storage` (`nvme`) and `network` (`network`) node.

### 4.3 `TelemetrySnapshot` (`schema_version: "1.0"`)
Emitted at 1 Hz from the single-producer broadcaster (`maxsize=2` drop-oldest per client):

- `schema_version: Literal["1.0"]`
- `timestamp: datetime`
- `sys_power_watts: float | None`
- `fan_rpm: int | None`
- `thermal_throttle: bool`
- `nodes: dict[str, NodeMetrics]`
  - `utilization_pct: float | None` (`0..100`)
  - `active_utilization_pct: float | None`
  - `freq_mhz: int | None`
  - `power_watts: float | None`
  - `temp_c: float | None`
  - `used_gb: float | None`
  - `total_gb: float | None`
  - `swap_used_gb: float | None`
  - `read_mb_s: float | None`
  - `write_mb_s: float | None`
  - `tier: Literal["idle", "nominal", "elevated", "critical"]`
- `edges: dict[str, EdgeFlow]`
  - `activity_pct: float` (`0..100`, derived from endpoint utilization or bus I/O throughput)
  - `throughput_mb_s: float | None`
  - `direction: Literal["bidirectional", "src_to_dst", "dst_to_src"]`
  - `tier: Literal["idle", "nominal", "elevated", "critical"]`
- `top_processes: list[ProcessSummary]`
- `training_step: TrainingStepMetrics | None`

---

## 5. Frontend: Component Selector, Communication Filtering & Dynamic Isometric Board

### 5.1 Component Selector Bar
Located in the HUD header, persisted to `localStorage` and synced to URL query `?nodes=gpu.0,mem.vram.0`:
- **`All` button:** Selects every detected node in `TopologyManifest.nodes`.
- **Auto-generated Smart Presets:** Dynamically computed from detected node kinds:
  - `Compute ↔ Memory` (`cpu` + `gpu` + `memory`)
  - `GPU Pipeline` (all `gpu` + their `vram`/`uma` + `cpu`, shown only when GPU detected)
  - `I/O & Storage` (`memory` + `storage` + `network`)
- **Per-Node Toggle Pills:** One pill per detected node showing status dot (`● ◎ ▲ ◆`) + short label. Clicking toggles inclusion; clicking its **Focus** button (or double-clicking the pill) isolates **only that single component**.
- **Invariant:** At least 1 node must remain selected at all times.

### 5.2 Communication Link Filtering (`computeVisibleGraph`)
Pure TypeScript function (`frontend/src/layout/graphFilter.ts`) taking `(manifest, selectedIds)`:
1. **Direct Edges:** Include every `BusEdge` where both `source` and `target` are in `selectedIds` (`kind: "direct"`).
2. **Bridged Indirect Edges:** For every pair of selected nodes `(A, B)` that have **no** direct edge between them and are not already connected through other selected nodes, run BFS over `manifest.edges`. If a shortest path exists exclusively through *unselected* intermediate nodes (e.g., `gpu.0 → mem.uma → storage.nvme0`), emit a **virtual bridged edge** (`kind: "bridged"`, `viaLabels: ["Unified Memory"]`, `underlyingEdgeIds: [...]`). Its displayed flow tier is the minimum non-idle (bottleneck) tier along the path, rendered as a distinct dashed animated trace with a `via <intermediate>` badge.
3. **Single-Component Mode (`selectedIds.size === 1`):** Returns 0 edges and sets `layoutMode = "hero"`.

### 5.3 Deterministic Dynamic Isometric Layout (`computeIsometricLayout`)
Pure TypeScript function (`frontend/src/layout/isometricLayout.ts`) — runs **only** when `manifest` or `selectedIds` changes (never on 1 Hz telemetry ticks):
- **`hero` mode (1 node):** Centers a scaled-up 3D Obsidian Silicon block in the SVG viewport with expanded capability meters and an inline 60s sparkline directly below.
- **`bridge` mode (2–3 nodes):** Places nodes symmetrically along the isometric horizontal/triangular axis with wide, clearly labeled bus traces between them.
- **`board` mode (4+ nodes):** Assigns nodes to 3 isometric tiers matching hardware hierarchy:
  - Tier 0 (Top): `cpu`, `gpu`, `npu`
  - Tier 1 (Middle): `memory` (`uma`, `ram`, `vram`)
  - Tier 2 (Bottom): `storage`, `network`
  - Within each tier, nodes are evenly spaced along the isometric grid with collision-free bus routing.
- **Capability-Aware Rendering:** Each `ComponentNode` renders only gauges declared in `node.capabilities` (never displays `0W` or `NaN` for unavailable sensors).
- **Accessibility & Performance Preserved:** `>= 4.5:1` contrast, `2px` focus rings, non-color tier symbols (`● ◎ ▲ ◆`), `prefers-reduced-motion`, hidden-tab animation auto-pause, keyboard shortcuts (`Space` Pause, `Esc` close drawer).

### 5.4 Online `SIM` Mode Profiles
`frontend/src/simulator/profiles.ts` provides 4 complete `(TopologyManifest, SimulatorFn)` profiles selectable in `SIM` mode:
1. `Apple M1 (16GB UMA)` — 4E/4P CPU, 8-core GPU, ANE, UMA, SSD, Net
2. `Apple M4 Max (64GB UMA)` — 4E/12P CPU, 40-core GPU, ANE, UMA, SSD, Net
3. `Linux AI Workstation (Dual RTX 4090)` — 16-core CPU, 2× GPU, 2× 24GB VRAM, 128GB RAM, NVMe, 10GbE
4. `Cloud Compute Node (32-Core CPU)` — CPU, 64GB RAM, 2× NVMe, 10GbE (no GPU)

When the frontend fails its initial `/api/v1/topology` fetch (e.g., hosted statically on GitHub Pages), it automatically switches to `SIM` mode and displays a dismissible banner: `"Viewing simulated hardware · Run uvx silicon-viz to monitor your machine live"`.

---

## 6. Error Handling & Resilience

- **Probe Timeout & Isolation:** Each probe's `discover()` has a 2-second `asyncio.wait_for` timeout; `sample()` has a 1-second timeout. Exceptions are caught per probe, logged with `probe_id`, and never abort other probes or the broadcaster.
- **Subprocess Watchdog:** `AppleSiliconProbe` and `NvidiaGpuProbe` restart stalled subprocesses after 5s of stdout silence with exponential backoff (`1s, 2s, 4s, max 15s`).
- **Missing Optional Binaries:** On Apple Silicon without `macmon`, the CLI prints a one-line hint (`Tip: install macmon via 'brew install macmon' for GPU/ANE/power telemetry`) and still launches cleanly using `HostCpuMemProbe` + `HostIoProbe`.
- **Local-Only Security Default:** CLI binds to `127.0.0.1` by default. If `--host 0.0.0.0` is passed, `POST /api/v1/training/step` requires an `--auth-token` bearer token (or is disabled with a warning).

---

## 7. Packaging, CLI & Distribution

- **Python Package (`backend/pyproject.toml`):**
  - Build backend: `hatchling`.
  - Package name: `silicon-viz`, version `1.0.0`.
  - CLI entry point: `silicon-viz = "app.cli:main"`.
  - Bundled static assets: `frontend/dist` copied into `backend/app/static/` at build time so `wheel` / `sdist` is completely self-contained.
- **CLI Flags (`silicon-viz`):**
  - `--port` (default `8765`), `--host` (default `127.0.0.1`), `--auth-token` (required for `POST /api/v1/training/step` when bound to non-loopback host), `--no-open` (skip auto-opening browser), `--version`.
- **GitHub Actions Workflows:**
  - `.github/workflows/ci.yml`: runs `pytest` + `tsc -b && vite build` + wheel smoke test on PRs/pushes.
  - `.github/workflows/pages.yml`: builds `frontend` with `VITE_STATIC_DEMO=true` and deploys to GitHub Pages for zero-install online demos.

---

## 8. Hermetic Testing Plan

- **Backend (`cd backend && uv run pytest -v`):**
  - `test_contracts_v1.py`: `TopologyManifest` and `TelemetrySnapshot` validation and `schema_version` checks.
  - `test_probes.py`: unit tests for `AppleSiliconProbe` (M1 & M4 fixtures), `NvidiaGpuProbe` (single & dual GPU CSV fixtures), `AmdGpuProbe` (mock sysfs tmpdir), `HostCpuMemProbe`, and `HostIoProbe` (negative delta clamping).
  - `test_orchestrator.py`: partial probe failure isolation, 2s discovery timeout, unified vs. discrete edge auto-inference, and `ProbeV1` plugin registration.
  - `test_api_v1.py`: `/api/v1/topology`, `/ws/v1/telemetry` handshake + streaming, legacy `/ws/telemetry` alias, and CLI argument parsing.
- **Frontend (`cd frontend && npm test && npm run build`):**
  - `graphFilter.test.ts`: All / subset / single-node selection, direct edges, and BFS bridged indirect edges (`via` hops).
  - `isometricLayout.test.ts`: Deterministic coordinates for 1, 2, 3, and 8+ node topologies with zero overlapping bounds.
  - `npm run build` (`tsc -b && vite build`) passes cleanly with bundle size check.
