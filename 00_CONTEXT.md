# 00_CONTEXT.md — Project Context & Decision Log

## Current Project Phase
- **Phase:** `v1.0.0` Universal Cross-Platform Hardware Telemetry Redesign (In Progress on `feat/universal-telemetry`; `main` untouched at `v0.2.0`)
- **Active Branch:** `feat/universal-telemetry` (Tasks 1–4 committed & reviewed; Tasks 5–6 WIP in working tree; Tasks 7–10 pending)
- **Repository:** `https://github.com/faizanbukhari22/m1-telemetry-viz`
- **Design Spec:** `docs/superpowers/specs/2026-11-24-universal-telemetry-design.md`
- **Implementation Plan:** `docs/superpowers/plans/2026-11-24-universal-telemetry.md`

## Architecture Decision Records (ADRs)

| ADR ID | Date | Title | Status | Summary / Rationale |
|---|---|---|---|---|
| ADR-001 | 2026-11-24 | Graph-Driven Universal Hardware Topology & Versioned `ProbeV1` | Accepted | Replace hardcoded M1 fields with startup `TopologyManifest` (`nodes[]` + `edges[]`) and 1 Hz `TelemetrySnapshot` (`schema_version: "1.0"`). Pluggable OS-native zero-bloat probes (`ProbeV1` + `entry_points`) keep runtime `< 3%` CPU and avoid unused vendor SDKs. |
| ADR-002 | 2026-11-24 | Selectable Component Communication & BFS Bridged Links | Accepted | Users can toggle All, presets, any subset, or 1× Solo Focus. Pure-SVG deterministic layout (`hero` / `bridge` / `board`) + BFS indirect path bridging (`via <hop>`) avoids heavy graph/3D libraries. |
| ADR-003 | 2026-11-24 | `silicon-viz` Python CLI Wheel + GitHub Pages `SIM` Demo | Accepted | Bundle `frontend/dist` inside the Python wheel (`hatchling`) for 1-command `uvx silicon-viz` install without Node.js or Gatekeeper/SmartScreen warnings, paired with a zero-install GitHub Pages `SIM` demo (4 hardware profiles). |
