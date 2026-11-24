# Apple M1 Hardware Telemetry Visualizer

A low-overhead, local macOS desktop web application that visualizes real-time Apple M1 hardware telemetry and subsystem data flow on an interactive 2D isometric board — without requiring `sudo`.

## Prerequisites

- **macOS on Apple Silicon (M1)**
- **`macmon`** via Homebrew: `brew install macmon`
- **`uv`** (Python 3.12+) and **Node.js / npm**

## Quick Start (Single-Command Mode)

1. Build the frontend static bundle:
   ```bash
   cd frontend
   npm install
   npm run build
   ```

2. Start the FastAPI backend (serves both `ws://localhost:8765/ws/telemetry` and the built `frontend/dist` SPA):
   ```bash
   cd ../backend
   uv sync
   uv run uvicorn app.main:app --host 127.0.0.1 --port 8765
   ```

3. Open **http://127.0.0.1:8765** in your browser.

## Development Mode (Hot Reload)

Run the backend and Vite dev server in separate terminals:

```bash
# Terminal 1: Backend
cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8765 --reload

# Terminal 2: Frontend (proxies /ws and /health to 127.0.0.1:8765)
cd frontend && npm run dev
```

## Hermetic Backend Tests

```bash
cd backend
uv run pytest -v
```

## Architecture Highlights

- **Single-Producer Broadcaster:** One `macmon pipe -i 1000` subprocess runs inside FastAPI `lifespan` regardless of how many browser tabs connect, with bounded (`maxsize=2`) drop-oldest per-client queues.
- **Sleep/Wake Resilience:** 5-second stdout read timeout watchdog restarts stalled `macmon` subprocesses; `psutil` monotonic I/O deltas clamp negative post-sleep counter resets to `0.0`.
- **Observer-Effect Budget:** Static pre-rendered SVG glow halos + compositor-only CSS transitions (`opacity` and `stroke-dashoffset`) keep browser and daemon overhead minimal.
