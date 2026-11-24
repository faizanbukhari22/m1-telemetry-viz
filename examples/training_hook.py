"""Zero-dependency helper for pushing real per-step MLX / PyTorch MPS timings
to the Apple M1 Hardware Telemetry Visualizer (`POST /api/training/step`).

Usage inside your training loop:
    from examples.training_hook import report_training_step

    report_training_step(
        run_name="mlx-lora-qwen7b",
        step=step,
        data_load_ms=dl_ms,
        forward_backward_ms=fw_ms,
        optimizer_sync_ms=sync_ms,
        tokens_per_sec=tps,
        loss=float(loss),
    )
"""

from __future__ import annotations

import json
import time
import urllib.request


def report_training_step(
    run_name: str,
    step: int,
    data_load_ms: float,
    forward_backward_ms: float,
    optimizer_sync_ms: float,
    tokens_per_sec: float | None = None,
    loss: float | None = None,
    url: str = "http://127.0.0.1:8765/api/training/step",
) -> None:
    """Fire-and-forget JSON POST (silently ignores if dashboard isn't running)."""
    payload = {
        "run_name": run_name,
        "step": step,
        "data_load_ms": data_load_ms,
        "forward_backward_ms": forward_backward_ms,
        "optimizer_sync_ms": optimizer_sync_ms,
        "tokens_per_sec": tokens_per_sec,
        "loss": loss,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=0.5):
            pass
    except Exception:
        pass


if __name__ == "__main__":
    print("Sending 10 simulated training steps to http://127.0.0.1:8765/api/training/step ...")
    for s in range(1, 11):
        report_training_step(
            run_name="demo-mlx-lora",
            step=s,
            data_load_ms=4.2 + (s % 3) * 0.6,
            forward_backward_ms=66.0 + (s % 4) * 2.5,
            optimizer_sync_ms=8.8 + (s % 2) * 0.9,
            tokens_per_sec=43.5 - (s % 3) * 0.8,
            loss=max(0.5, 2.2 - s * 0.11),
        )
        time.sleep(1.0)
    print("Done.")
