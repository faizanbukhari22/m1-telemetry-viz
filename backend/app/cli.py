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
    """Return True when the bind host targets the local loopback interface."""
    return host in ("127.0.0.1", "localhost", "::1")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse command-line options for the silicon-viz server."""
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
    """Start the Silicon Viz FastAPI server and optionally open the browser."""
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
