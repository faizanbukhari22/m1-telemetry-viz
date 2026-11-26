# HANDOVER.md — Session Handover Memory

**Last Updated:** 2026-11-26  
**Workspace:** `/Users/faizanbukhari/Downloads/Projects/extra tools/m1-telemetry-viz`  
**GitHub Repo:** `https://github.com/faizanbukhari22/m1-telemetry-viz`  
**Active Branch:** `feat/universal-telemetry` (`main` is completely untouched at `7e8ae97`)  
**Latest Release Tag (on `main`):** `v0.2.0`

---

## 1. Active Initiative: Universal Cross-Platform Hardware Telemetry (`v1.0.0` / `silicon-viz`)
- **Spec:** `docs/superpowers/specs/2026-11-24-universal-telemetry-design.md` (committed `1021f2d`)
- **Implementation Plan (10 TDD Tasks):** `docs/superpowers/plans/2026-11-24-universal-telemetry.md` (committed `324f178`)
- **Execution Mode:** Subagent-Driven Development (SDD) on branch `feat/universal-telemetry`
- **SDD Progress Ledger:** `/Users/faizanbukhari/.gemini/antigravity/brain/3ec1735f-8c18-46f8-8959-03c7215832b2/scratch/sdd/2026-11-24-universal-telemetry/progress.md`

### Key Design Decisions Locked In
1. **Cross-platform auto-detection** (macOS Apple Silicon M1–M4, Linux, Windows) with zero unnecessary OS dependencies (`psutil`, stdlib, `macmon` CLI, `nvidia-smi` CLI, Linux `/sys/class/drm` sysfs).
2. **Customizable Component Communication View:** Users can select **All**, smart presets, any **subset**, or **1× Solo Focus** on a single component. Unselected intermediate nodes are bridged via BFS (`via <hop>` dashed traces with bottleneck flow tier).
3. **Strict Versioning:** `schema_version: "1.0"` on all payloads, `/api/v1/*` + `/ws/v1/telemetry` (legacy routes aliased), `ProbeV1` protocol (`probe_api_version = 1`) + `entry_points(group="silicon_viz.probes")`.
4. **Distribution:** Single Python CLI (`silicon-viz`, bundling `frontend/dist` inside `app/static`) installable via `uvx` / `pipx` + optional Homebrew Tap, plus a zero-install GitHub Pages `SIM` demo (4 hardware profiles).

---

## 2. Exact Task Progress on `feat/universal-telemetry`

| Task | Scope | Status | Commits |
|---|---|---|---|
| **Task 1** | V1 contracts (`contracts_v1.py`) & `ProbeV1` (`probes/base.py`) | **Complete & Reviewed ✅** | `70bad12` |
| **Task 2** | `HostCpuMemProbe` & `HostIoProbe` (`psutil`) | **Complete & Reviewed ✅** | `c8443a2` |
| **Task 3** | SKU-aware `AppleSiliconProbe` (M1–M4 clocks + 5s watchdog) | **Complete & Reviewed ✅** | `38a491d` |
| **Task 4** | `NvidiaGpuProbe` (`nvidia-smi` CSV) & `AmdGpuProbe` (sysfs) | **Complete & Reviewed ✅** | `5774e29` |
| **Tasks 5–6** | `DiscoveryOrchestrator`, `UniversalBroadcaster`, `/api/v1/*` & `/ws/v1/telemetry` | **WIP (Uncommitted in working tree)** — interrupted by server restart before pytest/commit/review | Uncommitted files below |
| **Task 7** | Frontend V1 types, `computeVisibleGraph` (BFS), `computeIsometricLayout` | **Pending** | — |
| **Task 8** | 4 `SIM` hardware profiles & `useUniversalTelemetry` hook | **Pending** | — |
| **Task 9** | `ComponentFilterBar`, dynamic `UniversalBoard`, `App.tsx` integration | **Pending** | — |
| **Task 10** | `silicon-viz` CLI, wheel bundler (`scripts/build_package.sh`), CI + GitHub Pages workflows | **Pending** | — |

### Uncommitted WIP Files (Tasks 5–6)
Present in working tree on `feat/universal-telemetry`:
- `backend/app/orchestrator.py` (untracked)
- `backend/app/broadcaster_v1.py` (untracked)
- `backend/app/main.py` (modified)
- `backend/tests/test_orchestrator.py` (untracked)
- `backend/tests/test_api_v1.py` (untracked)

### Verified Baseline (through Task 4)
- `cd backend && uv run pytest -v` → **72 passed** (last verified at `5774e29`).
- Note from Task 2: `backend/app/collectors/processes.py` exposes `ProcessSampler` (not `sample_top_processes`), so `HostIoProbe` uses `ProcessSampler(...).sample`.

### Deferred Minor Review Notes (For Final Whole-Branch Review)
- Task 1: `contracts_v1.py` re-exports without `__all__`; `test_contracts_v1.py` unused `BusEdge` import and missing topology envelope / `84.9` boundary assertion.
- Tasks 2–4: `_watch_loop` subprocess tests not mocked; `amd_gpu.py` `vendor_file.read_text()` lacks `try/except OSError`; `host_io.py` redundant process cache when using `ProcessSampler`.

---

## 3. How to Resume in the Next Session

1. Verify you are on `feat/universal-telemetry` (`main` must remain untouched):
   ```bash
   cd "/Users/faizanbukhari/Downloads/Projects/extra tools/m1-telemetry-viz"
   git branch --show-current
   ```
2. Verify and finish **Tasks 5–6** (already written in working tree):
   ```bash
   cd backend && uv run pytest -v
   ```
   Fix any test issues, commit Tasks 5 and 6 on `feat/universal-telemetry`, and run the Task 5–6 review.
3. Continue executing **Tasks 7 → 10** from `docs/superpowers/plans/2026-11-24-universal-telemetry.md` (Subagent-Driven Development), followed by the final whole-branch review and `finishing-a-development-branch`.
