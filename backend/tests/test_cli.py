from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from app.cli import is_loopback_host, main, parse_args


def test_cli_defaults_to_loopback_port_8765() -> None:
    args = parse_args([])
    assert args.host == "127.0.0.1"
    assert args.port == 8765
    assert args.no_open is False
    assert args.auth_token is None
    assert is_loopback_host(args.host) is True
    assert is_loopback_host("localhost") is True
    assert is_loopback_host("::1") is True
    assert is_loopback_host("0.0.0.0") is False


def test_cli_parses_custom_flags() -> None:
    args = parse_args(["--host", "0.0.0.0", "--port", "9000", "--no-open", "--auth-token", "tok"])
    assert args.host == "0.0.0.0"
    assert args.port == 9000
    assert args.no_open is True
    assert args.auth_token == "tok"


def test_cli_version_flag(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc_info:
        parse_args(["--version"])
    assert exc_info.value.code == 0
    captured = capsys.readouterr()
    assert "silicon-viz 1.0.0" in captured.out


def test_main_enforces_auth_on_non_loopback(capsys: pytest.CaptureFixture[str]) -> None:
    fake_app = MagicMock()
    with (
        patch("app.cli.create_app", return_value=fake_app) as mock_create_app,
        patch("app.cli.uvicorn.run") as mock_uvicorn_run,
        patch("app.cli.threading.Thread") as mock_thread,
    ):
        main(["--host", "0.0.0.0", "--port", "9001"])

    mock_create_app.assert_called_once_with(
        auth_token=None,
        require_auth_for_training=True,
    )
    mock_uvicorn_run.assert_called_once_with(
        fake_app, host="0.0.0.0", port=9001, log_level="info"
    )
    mock_thread.assert_not_called()
    captured = capsys.readouterr()
    assert "POST /api/v1/training/step is disabled" in captured.out


def test_main_loopback_skips_auth_and_honors_no_open() -> None:
    fake_app = MagicMock()
    with (
        patch("app.cli.create_app", return_value=fake_app) as mock_create_app,
        patch("app.cli.uvicorn.run") as mock_uvicorn_run,
        patch("app.cli.threading.Thread") as mock_thread,
    ):
        main(["--no-open"])

    mock_create_app.assert_called_once_with(
        auth_token=None,
        require_auth_for_training=False,
    )
    mock_uvicorn_run.assert_called_once_with(
        fake_app, host="127.0.0.1", port=8765, log_level="info"
    )
    mock_thread.assert_not_called()
