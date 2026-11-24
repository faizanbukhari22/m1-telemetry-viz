# CLAUDE.md — Apple M1 Hardware Telemetry Visualizer

## 1. Architectural Invariants
- **Decoupled Layers:**
  - `backend/app/collectors/` owns OS/hardware sampling (`macmon`, `psutil`) and MUST NOT import FastAPI, WebSockets, or HTTP types.
  - `backend/app/contracts.py` is the single schema boundary (frozen Pydantic v2 models); `frontend/src/types/telemetry.ts` MUST mirror it 1:1.
  - `backend/app/thresholds.py` contains pure, stateless classification functions only.
  - `backend/app/broadcaster.py` enforces a **single-producer** `macmon` collector in FastAPI `lifespan` with bounded per-client `asyncio.Queue(maxsize=2)` drop-oldest backpressure. Never spawn `macmon` per WebSocket connection.
- **Strict Typing Contracts:**
  - Python: Explicit type annotations on all functions, parameters, and return values. No `Any` unless strictly justified in an inline comment. Frozen Pydantic v2 models (`ConfigDict(frozen=True)`) at all API/WS boundaries.
  - TypeScript: `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`. No `any` or implicit types.
- **Observer-Effect & Metric Honesty:**
  - Combined footprint MUST stay `< 3%` CPU and `< 0.5W` GPU; zero `sudo` required by default.
  - Never animate SVG `<feGaussianBlur>` dynamically; use compositor-only CSS (`opacity`, `stroke-dashoffset`) with `prefers-reduced-motion` and hidden-tab auto-pause.
  - Never fabricate unmeasurable metrics (e.g., SLC ns latency, raw DRAM GB/s, missing M1 GPU temp). Badge estimates `(est.)` and proxies `(proxy)`.
  - Clamp negative `psutil` I/O deltas to `0.0` and enforce the 5-second `macmon` stdout watchdog.

## 2. Engineering Guardrails
- **Explicit Uncertainty:** If you are uncertain about hardware behavior, schema fields, or requirements, explicitly state **"I don't know"** rather than guessing or fabricating details.
- **Mandatory Citations:** Before modifying or summarizing existing code, cite the **exact file path and line numbers** (e.g., `backend/app/collectors/macmon.py:L115-L135`).
- **No Unverified Claims:** Never claim tests pass, builds succeed, or overhead is within budget without running the exact verification command on the current working tree and reading its full output.

## 3. Required Verification (Before Marking Any Task Complete)
All commands MUST exit `0` with zero failures:
```bash
# 1. Backend hermetic test suite (offline, zero live hardware dependency)
cd backend && uv run pytest -v

# 2. Frontend strict TypeScript check + production Vite bundle
cd frontend && npm run build
```
When changing collectors, broadcaster, or WebSocket transport, also verify against live `macmon` on Apple Silicon (1 active `macmon` PID across multiple WS clients, `< 3%` CPU).

## 4. Blast-Radius Rule
Before modifying **shared state** (`TelemetryBroadcaster`, `useTelemetry`), **data contracts** (`contracts.py`, `telemetry.ts`), or **multi-agent / async pipelines** (`MacmonCollector` subprocess lifecycle), you MUST explicitly list:
1. **Downstream Dependencies:** Every module, endpoint, UI component, and test fixture that reads or serializes the changed interface.
2. **Potential Race Conditions:** Subprocess restart/EOF races, queue backpressure drops, TTL expiry races, or React WebSocket reconnect overlaps.
3. **Rollback Steps:** Exact `git` revert or additive-compatibility fallback steps if live telemetry regresses.
