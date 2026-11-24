# HANDOVER.md — Session Handover Memory

**Last Updated:** 2026-11-24
**Workspace:** `/Users/faizanbukhari/Downloads/Projects/extra tools/m1-telemetry-viz`
**GitHub Repo:** `https://github.com/faizanbukhari22/m1-telemetry-viz` (private, `main` branch)
**Latest Release Tag:** `v0.2.0`

---

## 1. Current State (Verified Green)
- **v0.1.0 (Tagged):** Core Apple M1 hardware telemetry visualizer — `macmon` (`IOReport`/SMC) + `psutil` monotonic I/O backend, single-producer WebSocket broadcaster (`maxsize=2` drop-oldest), 2D isometric SVG board, `LIVE | SIM` mode, `SCALED | ACTIVE` utilization switch, 4 deterministic presets.
- **v0.2.0 (Tagged):** 3D **Obsidian Silicon** AI Telemetry Console:
  - Pure-SVG 3D extruded silicon blocks (cast shadows, metallic bevel walls, 4-core P/E & 8-core GPU die etching, front-bevel VRAM/UMA fill gauges, twin stacked LPDDR4X memory & twin NAND modules, non-color tier symbols `● ◎ ▲ ◆`).
  - Live `gpu_alloc_gb`, `gpu_in_use_gb`, `sys_power_watts`, `fan_rpm`, `thermal_throttle` detection, and 3s-cached `top_processes` (`backend/app/collectors/processes.py`).
  - Collapsible right `InspectorDrawer` with 60s inline SVG sparklines, Anomaly Feed, Top Processes, and Training Hook tab.
  - Optional `POST /api/training/step` endpoint (10s TTL) + zero-dep `examples/training_hook.py` for MLX / PyTorch MPS real per-step travel-time overlays (`data_load_ms → forward_backward_ms → optimizer_sync_ms`, `tokens_per_sec`).
  - UI/UX Pro Max compliance: `>= 4.5:1` contrast, `2px` focus rings, `Pause` (`Space`), `SCALED|ACTIVE` (`S`), `1–4` presets, `Esc` close, `prefers-reduced-motion`, hidden-tab animation auto-pause.
- **Governance Docs Added:** `CLAUDE.md` (38 lines), `00_CONTEXT.md` (phase + ADR table), `docs/superpowers/specs/2026-11-24-v2-ai-telemetry-console-design.md`.

## 2. Verification Baseline
- **Backend (`cd backend && uv run pytest -v`):** `56 passed` (hermetic, offline).
- **Frontend (`cd frontend && npm run build`):** `tsc -b && vite build` exits `0` (`82.6 KB` gzipped SPA in `frontend/dist`).
- **Live M1 Hardware:** Verified `macmon 0.12.1` without `sudo`, single `macmon` PID across 3 concurrent WS clients, steady-state backend overhead `~0.6% CPU` (well under `< 3% CPU / < 0.5W GPU` budget).

## 3. Environment & Quick Launch
- **Hardware:** Apple M1 (16 GB Unified Memory, macOS).
- **Binaries:** `/opt/homebrew/bin/macmon` (0.12.1), `/opt/homebrew/bin/uv`, `/opt/homebrew/bin/node`, `/opt/homebrew/bin/npm`, `/opt/homebrew/bin/gh` (authenticated as `faizanbukhari22`).
- **Run Single-Command Dashboard:**
  ```bash
  cd "/Users/faizanbukhari/Downloads/Projects/extra tools/m1-telemetry-viz/backend"
  uv run uvicorn app.main:app --host 127.0.0.1 --port 8765
  ```
  Open `http://127.0.0.1:8765`. *(If an older v0.1.0 server is still bound to `:8765`, restart it first.)*
- **Design Reference in Canva:** `https://canva.link/sh65cx8gvgqxl8e` (Design ID: `DAHb2NVGjKo`).

## 4. Known Blind Spots & Next Milestone (`v0.3.0`)
1. **Python Static Tooling:** Add `ruff` and `mypy` to `backend/pyproject.toml` `[dependency-groups].dev` and enforce in `CLAUDE.md` verification.
2. **Apple Silicon SKU Portability:** Replace hardcoded M1 peak clock constants (`3204 MHz` / `1278 MHz` in `backend/app/collectors/macmon.py`) with dynamic/SKU-aware baselines.
3. **Session Recording & Comparison (`v0.3.0`):** Add record/stop toggle to export `JSONL`/`CSV` runs and compare MLX/PyTorch training runs side by side.
4. **Optional CI:** Add `.github/workflows/ci.yml` (`pytest` + `npm run build`) when ready.
5. **Security Note:** `POST /api/training/step` assumes `127.0.0.1` local binding only; add bearer token if ever bound to `0.0.0.0`.
