# Silicon Viz — Universal Hardware Telemetry Visualizer

A low-overhead, cross-platform hardware telemetry visualizer that auto-detects your machine's compute, memory, storage, and network topology and streams real-time utilization, clocks, power, thermals, and subsystem data flow on an interactive 2D isometric board — **without requiring `sudo`**.

## Highlights

- **Auto-Detected Hardware Topology:** Automatically discovers hardware across **macOS (Apple Silicon M1–M4)**, **Linux**, and **Windows** using zero-extra-dependency probes (`macmon`, `nvidia-smi`, Linux `/sys/class/drm` sysfs, and `psutil`).
- **Interactive Isometric Board:** Dynamic SVG topology layout with animated bus traffic (`UMA`, `DRAM`, `PCIe`, `NVMe`, `Network`), component filtering, solo focus, and a 60-second rolling sparkline inspector.
- **Built-in Simulator (`SIM` Mode):** Explore reference topologies (`Apple M1`, `Apple M4 Max`, `Dual RTX 4090 AI Workstation`, `Cloud 32-Core Compute Node`) even without a local backend running.
- **ML Training Step Hook:** Optional `POST /api/v1/training/step` endpoint (with 10s TTL and optional bearer auth on non-loopback hosts) to overlay live data-load, forward/backward, optimizer sync latency, tokens/sec, and loss directly in the UI.
- **Low Observer Effect:** Single-producer 1 Hz broadcaster with bounded (`maxsize=2`) drop-oldest subscriber queues, 5-second subprocess watchdogs, monotonic I/O delta clamping across sleep/wake, and 3-second cached top-process sampling.

---

## Architecture

```mermaid
flowchart TB
    subgraph HW["Hardware & OS Sources"]
        MACMON["macmon pipe -i 1000 (macOS Apple Silicon)"]
        NVSMI["nvidia-smi CSV stream (NVIDIA GPUs)"]
        SYSFS["Linux /sys/class/drm sysfs (AMD GPUs)"]
        PSUTIL["psutil (CPU, RAM, Disk, NIC, Processes)"]
        TRAIN["Training Script (MLX / PyTorch)"]
    end

    subgraph BE["Python Backend (FastAPI + Uvicorn · Port 8765)"]
        subgraph PROBES["Pluggable Probes (ProbeV1)"]
            P_APPLE["AppleSiliconProbe"]
            P_NV["NvidiaGpuProbe"]
            P_AMD["AmdGpuProbe"]
            P_CPU["HostCpuMemProbe"]
            P_IO["HostIoProbe + ProcessSampler"]
        end

        ORCH["DiscoveryOrchestrator (TopologyManifest + Edge Inference)"]
        BCAST["UniversalBroadcaster (1 Hz Fan-Out + Drop-Oldest Queues)"]

        subgraph API["HTTP & WebSocket API"]
            REST_TOPO["GET /api/v1/topology"]
            REST_HEALTH["GET /api/v1/health"]
            REST_TRAIN["POST /api/v1/training/step"]
            WS["WS /ws/v1/telemetry"]
            STATIC["Bundled Static SPA"]
        end
    end

    subgraph FE["Frontend SPA (React 19 + TypeScript + Tailwind · Vite)"]
        HOOK["useUniversalTelemetry Hook"]
        SIM["SIM Hardware Profiles"]
        LAYOUT["graphFilter + isometricLayout"]
        UI["UniversalBoard · HudOverlay · FilterBar · InspectorDrawer"]
    end

    MACMON --> P_APPLE
    NVSMI --> P_NV
    SYSFS --> P_AMD
    PSUTIL --> P_CPU
    PSUTIL --> P_IO

    P_APPLE & P_NV & P_AMD & P_CPU & P_IO --> ORCH
    ORCH --> BCAST
    TRAIN -->|"HTTP POST"| REST_TRAIN --> BCAST
    BCAST --> REST_TOPO & REST_HEALTH & WS

    REST_TOPO -->|"1. TopologyManifest"| HOOK
    WS -->|"2. 1 Hz TelemetrySnapshot"| HOOK
    SIM -.->|"SIM mode / static demo"| HOOK
    HOOK --> LAYOUT --> UI
    STATIC -.-> FE
```

---

## Project Structure

```text
m1-telemetry-viz/
├── .github/
│   └── workflows/
│       ├── ci.yml                 # Backend pytest, frontend vitest/build, wheel smoke check
│       └── pages.yml              # GitHub Pages static SIM demo deployment
├── backend/
│   ├── app/
│   │   ├── collectors/            # Low-level macmon, host I/O, and cached process samplers
│   │   ├── probes/                # Pluggable ProbeV1 hardware probes (Apple, NVIDIA, AMD, CPU/RAM, I/O)
│   │   ├── broadcaster_v1.py      # Single-producer 1 Hz fan-out broadcaster with drop-oldest queues
│   │   ├── cli.py                 # `silicon-viz` CLI entry point
│   │   ├── contracts_v1.py        # Pydantic v1 TopologyManifest, TelemetrySnapshot, WsEnvelope
│   │   ├── main.py                # FastAPI app, REST/WS routes, static SPA mount
│   │   ├── orchestrator.py        # Probe discovery, fault isolation, bus edge inference
│   │   └── thresholds.py          # Load tier classification (idle / nominal / elevated / critical)
│   ├── tests/                     # Hermetic pytest suite (probes, orchestrator, API, CLI, thresholds)
│   └── pyproject.toml             # Hatchling package config (`silicon-viz`)
├── frontend/
│   ├── src/
│   │   ├── components/            # UniversalBoard, ComponentNode, HudOverlay, ComponentFilterBar, InspectorDrawer
│   │   ├── hooks/                 # useUniversalTelemetry (Live WS + SIM fallback + anomaly detection)
│   │   ├── layout/                # BFS bridged graphFilter & deterministic isometricLayout
│   │   ├── simulator/             # Built-in simulated hardware profiles
│   │   └── types/                 # TypeScript v1 telemetry contracts
│   ├── package.json
│   └── vite.config.ts
├── examples/
│   └── training_hook.py           # Example MLX / PyTorch training step reporter
├── scripts/
│   └── build_package.sh           # Builds frontend, bundles static assets, builds Python wheel
└── README.md
```

---

## Prerequisites

- **Python 3.12+** and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** and `npm` (only needed when building the frontend from source)
- **macOS Apple Silicon (optional, recommended):** [`macmon`](https://github.com/vladkens/macmon) for GPU, ANE, frequency, power, and thermal telemetry without `sudo`:
  ```bash
  brew install macmon
  ```
- **Linux / Windows with NVIDIA GPUs:** `nvidia-smi` on `PATH` (auto-detected)
- **Linux with AMD GPUs:** `/sys/class/drm` sysfs metrics (auto-detected)

---

## Quick Start

### 1. Build the Frontend & Bundle Static Assets

```bash
cd frontend
npm ci
npm run build
rm -rf ../backend/app/static
cp -R dist ../backend/app/static
```

### 2. Run Silicon Viz

```bash
cd ../backend
uv sync
uv run silicon-viz
```

This starts the backend on **`http://127.0.0.1:8765`** and opens your browser automatically.

### CLI Options

```bash
uv run silicon-viz --help
```

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--host` | `127.0.0.1` | Bind address |
| `--port` | `8765` | Bind port |
| `--auth-token` | `None` | Bearer token required for `POST /api/v1/training/step` on non-loopback hosts |
| `--no-open` | `False` | Do not automatically open the browser |
| `--version` | — | Print `silicon-viz` version |

---

## Development Mode (Hot Reload)

Run the FastAPI backend and Vite dev server in two terminals (Vite proxies `/api`, `/ws`, and `/health` to `127.0.0.1:8765`):

```bash
# Terminal 1 — Backend
cd backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8765 --reload

# Terminal 2 — Frontend
cd frontend
npm run dev
```

Open **`http://localhost:5173`**.

---

## ML Training Step Hook

Stream live training step timings from any local MLX or PyTorch script into the **Training** tab of the inspector drawer:

```bash
python3 examples/training_hook.py
```

Or send a `POST` request directly to `http://127.0.0.1:8765/api/v1/training/step`:

```json
{
  "run_name": "mlx-lora-qwen7b",
  "step": 42,
  "data_load_ms": 12.4,
  "forward_backward_ms": 185.2,
  "optimizer_sync_ms": 18.6,
  "tokens_per_sec": 310.5,
  "loss": 1.421
}
```

---

## Testing & Packaging

```bash
# Backend tests (hermetic — no hardware or sudo required)
cd backend
uv run pytest -v

# Frontend unit tests & typecheck/build
cd frontend
npm test
npm run build

# Build distributable Python wheel with bundled SPA assets
./scripts/build_package.sh
```

---

## Keyboard Shortcuts

- **`Space`** — Pause / Resume live telemetry updates
- **`Esc`** — Close the inspector drawer
