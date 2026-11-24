# Apple M1 Hardware Telemetry Visualizer — v2 Design Spec
**Date:** 2026-11-24
**Status:** Proposed for Review
**Target Hardware:** Apple M1 (4× P-cores, 4× E-cores, 8-core GPU, 16-core ANE, 16 GB LPDDR4X Unified Memory, NVMe SSD)
**Observer-Effect Budget:** `< 3%` combined CPU, `< 0.5W` GPU, zero `sudo` required by default

---

## 1. Objective & Target Persona
Upgrade the v0.1.0 Apple M1 Telemetry Visualizer into a high-craft **AI/ML & Systems Engineering Console** that lets engineers training, fine-tuning (MLX, PyTorch MPS, CoreML), or running local LLMs see:
- **Where compute is executing** (P-Cluster vs. E-Cluster vs. 8-Core GPU vs. ANE, in both `SCALED` and `ACTIVE` views).
- **How close memory is to the swap cliff** (16 GB UMA used/pressure/swap + GPU allocated vs. actively in-use VRAM).
- **How data moves between components** (measured NVMe SSD & Network `MB/s`, honest UMA bus visual proxy, plus **real per-step training travel times** via an optional 5-line Python Training Step Hook).
- **Power, thermal, and throttling behavior** (SoC W, System/Wall W, Fan RPM, CPU temp, and clock-drop throttle detection).
- **Trends over time** (60-second rolling inline SVG sparklines, anomaly feed, pause/freeze, and top process attribution).

---

## 2. Visual & 3D Component Design System (UI/UX Pro Max Compliant)

### 2.1 Color Palette — **Obsidian Silicon**
All tokens satisfy WCAG **≥ 4.5:1** text contrast on dark surfaces:

| Role | Token | Hex | Usage |
|---|---|---|---|
| Canvas Background | `--bg-canvas` | `#090D16` | Deep midnight obsidian board backdrop |
| Elevated Surface | `--bg-surface` | `#111827` | Frosted HUD bars, inspector drawer (`backdrop-blur-md`) |
| Card / Sub-panel | `--bg-card` | `#161F30` | Sparkline cards, process rows, anomaly items |
| Hairline Border | `--border-subtle` | `rgba(148, 163, 184, 0.18)` | `1px` specular panel edges |
| Primary Text | `--text-primary` | `#F8FAFC` | Headings, metric values (contrast > 15:1) |
| Secondary Text | `--text-muted` | `#94A3B8` | Labels, units, subtitles (contrast > 6.5:1) |
| Tier: `idle` | `--tier-idle` | `#3B82F6` / `#60A5FA` | Cool resting silicon + Circle (`●`) indicator |
| Tier: `nominal` | `--tier-nominal` | `#10B981` / `#22D3EE` | Healthy active load + Ring (`◎`) indicator |
| Tier: `elevated` | `--tier-elevated` | `#F59E0B` / `#FBBF24` | High load / warming + Triangle (`▲`) indicator |
| Tier: `critical` | `--tier-critical` | `#EF4444` / `#F87171` | Saturated / swap cliff / thermal + Diamond (`◆`) indicator |

### 2.2 3D-Style Isometric Hardware Components (Pure Inline SVG, Zero WebGL)
To achieve rich 3D visual depth while strictly respecting the `< 0.5W GPU` budget (no Three.js/WebGL and no animated `<feGaussianBlur>`):
- **Layered 3D Silicon Extrusions:** Every component renders with a dark cast shadow on the PCB plane, metallic gradient side walls (left darker, right catch-light), a beveled top chamfer rim (`1px` specular highlight), and subtle architectural hardware details:
  - **Apple M1 SoC Baseplate:** Multi-tier dark silicon interposer with chamfered package edge, corner alignment fiducials, and metallic pin-grid border ticks.
  - **P-Cluster & E-Cluster Dies:** Subdivided 4-core micro-die grid etching on the top face (4× Firestorm / 4× Icestorm tiles).
  - **8-Core Apple GPU:** 8-tile shader core array etching + live VRAM utilization fill bar along the front bevel.
  - **16-Core ANE:** Neural matrix grid pattern on top cap.
  - **Unified Memory (16 GB LPDDR4X):** Two side-by-side stacked 3D DRAM packages (matching the real M1 package layout!) with live memory-fill and swap-overflow side gauge.
  - **NAND Flash SSD Array:** Twin 3D NAND flash modules with directional read/write PCIe bus lanes.
  - **TB4 / Wi-Fi / BT Complex:** Shielded RF/I/O module with directional RX/TX lanes.
- **Compositor-Only Motion:**
  - Bus traces animate only `stroke-dashoffset` and static halo `opacity`.
  - **Hidden-Tab Auto-Pause:** `document.visibilityState === "hidden"` pauses all CSS bus animations to drop background GPU/CPU usage near `0%`.
  - **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` freezes moving dashes into crisp static directional traces.

### 2.3 Accessibility & Keyboard Controls
- **Non-Color Tier Encoding:** Every block displays both color and a distinct geometric tier symbol + text pill (`● IDLE`, `◎ NOM`, `▲ ELEV`, `◆ CRIT`).
- **Focus Visibility:** `2px solid #22D3EE` (`outline-offset: 2px`) on every interactive SVG block and HUD control.
- **Keyboard Shortcuts:**
  - `Space` — Pause / Resume live stream (freezes frame & sparklines for inspection)
  - `S` — Toggle `SCALED` / `ACTIVE` utilization view
  - `1`–`4` — Switch simulator presets (`Idle`, `MLX LLM`, `Compile`, `Swap Thrash`) when in Simulated mode
  - `Esc` — Close inspector drawer

---

## 3. Data Contract Extensions (`contracts.py` & `telemetry.ts`)

All new fields are **additive and optional** (backwards-compatible with v0.1.0 consumers):

```python
class ProcessSummary(BaseModel):
    model_config = ConfigDict(frozen=True)

    pid: int
    name: str
    cpu_pct: float = Field(ge=0.0)
    memory_mb: float = Field(ge=0.0)


class TrainingStepMetrics(BaseModel):
    """Optional real per-step timings pushed by an MLX/PyTorch training loop."""
    model_config = ConfigDict(frozen=True)

    run_name: str
    step: int = Field(ge=0)
    data_load_ms: float = Field(ge=0.0)
    forward_backward_ms: float = Field(ge=0.0)
    optimizer_sync_ms: float = Field(ge=0.0)
    tokens_per_sec: float | None = Field(default=None, ge=0.0)
    loss: float | None = None
    updated_at: datetime
```

Additions to existing models:
- **`MemoryState`**:
  - `gpu_alloc_gb: float = Field(default=0.0, ge=0.0)` *(from `macmon` `gpu_mem_alloc`)*
  - `gpu_in_use_gb: float = Field(default=0.0, ge=0.0)` *(from `macmon` `gpu_mem_in_use`)*
- **`TelemetryFrame`**:
  - `sys_power_watts: float | None = Field(default=None, ge=0.0)` *(from `macmon` `sys_power`)*
  - `fan_rpm: int | None = Field(default=None, ge=0)` *(from `macmon` `fans[0].rpm`)*
  - `thermal_throttle: bool = Field(default=False)` *(true when P-cluster or GPU util ≥ 85% while frequency drops ≥ 18% below peak)*
  - `top_processes: list[ProcessSummary] = Field(default_factory=list)` *(sampled every 3s via `psutil` to keep overhead < 0.3% CPU)*
  - `training_step: TrainingStepMetrics | None = Field(default=None)` *(attached when a training loop posts to `POST /api/training/step`; auto-expires after 10s of inactivity)*

---

## 4. Backend Architecture Updates

1. **`collectors/macmon.py`:**
   - Parse `gpu_mem_alloc`, `gpu_mem_in_use`, `sys_power`, and `fans[0].rpm` from `macmon` NDJSON.
   - Compute `thermal_throttle` using sustained P-cluster (`3204 MHz`) and GPU (`1278 MHz`) peak baselines.
2. **`collectors/processes.py` (new, lightweight):**
   - Samples top 5 processes by CPU/Memory every **3 seconds** (cached between ticks) using `psutil.process_iter(["pid", "name", "cpu_percent", "memory_info"])` so observer overhead stays negligible.
3. **Training Step Hook Endpoint (`main.py`):**
   - `POST /api/training/step` accepts `TrainingStepMetrics` JSON, stores it in the broadcaster with a 10-second TTL, and merges it into subsequent 1 Hz `TelemetryFrame` broadcasts.
   - Provide a tiny zero-dependency helper snippet (`examples/training_hook.py`) showing 5-line integration for **MLX** and **PyTorch MPS** loops.

---

## 5. Frontend Layout & Interactive Features

- **Top HUD Bar:**
  - Global metrics (fixed-width tabular numerals): `SoC W` | `Sys W` | `Peak °C` | `Fan RPM` | `UMA GB` | `GPU VRAM GB`
  - Controls: `PAUSE / LIVE` (`Space`) | `SCALED | ACTIVE` (`S`) | `LIVE | SIMULATED` | Throttle / Stale alert pill
- **Center Canvas (3D Isometric Board):**
  - Full-bleed `1400×800` SVG with upgraded 3D silicon blocks, beveled depth, live VRAM gauge on GPU, stacked DRAM blocks, and optional **Training Pipeline Overlay** pill when `training_step` is active (`DataLoader ms → GPU Fwd/Bwd ms → Sync ms • tok/s`).
- **Collapsible Right Inspector Drawer (320px frosted glass):**
  - Opens when clicking any block (or toggled via HUD button).
  - **60-Second Rolling SVG Sparkline** (ring buffer in `useTelemetry.ts`, `<polyline>` + shaded `<polygon>`, peak/avg/current readouts, zero external chart libraries).
  - **Block Telemetry Table** (Scaled vs. Active %, MHz, W, Temp, VRAM alloc/in-use, etc.).
  - **Compact Tabs inside Drawer:**
    1. **Inspector** (selected block + 60s sparkline)
    2. **Anomalies** (timestamped log of `elevated`/`critical`/throttle/swap-cliff events)
    3. **Processes** (top 5 CPU/RAM consumers)
    4. **Training** (live step travel-time breakdown `data_load_ms` / `forward_backward_ms` / `optimizer_sync_ms` + copyable 5-line Python hook snippet)

---

## 6. Verification Plan (Before v2 Completion)
1. **Hermetic PyTest Suite:** Add unit tests for `gpu_mem_alloc`/`gpu_mem_in_use`, `fan_rpm`, `sys_power`, `thermal_throttle` detection, `POST /api/training/step` TTL expiry, and process sampler caching.
2. **Frontend Build & Type-Check:** `tsc -b && vite build` exits `0` with zero warnings.
3. **Live M1 Audit:** Verify combined backend (`uvicorn` + `macmon`) remains `< 3%` CPU and `< 0.5W` GPU, verify `POST /api/training/step` lights up the travel-time overlay live, and verify `prefers-reduced-motion` + hidden-tab pause behavior.
