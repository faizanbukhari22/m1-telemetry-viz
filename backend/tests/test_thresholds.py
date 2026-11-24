import pytest

from app.thresholds import (
    classify_ane,
    classify_compute,
    classify_memory,
    classify_network,
    classify_ssd,
)


@pytest.mark.parametrize(
    ("util", "temp", "expected"),
    [
        (0.0, None, "idle"),
        (14.9, 50.0, "idle"),
        (15.0, 50.0, "nominal"),
        (59.9, 75.0, "nominal"),
        (60.0, 50.0, "elevated"),
        (84.9, 75.0, "elevated"),
        (10.0, 75.1, "elevated"),
        (85.0, 50.0, "critical"),
        (10.0, 85.0, "critical"),
        (100.0, 95.0, "critical"),
    ],
)
def test_classify_compute_boundaries(util: float, temp: float | None, expected: str) -> None:
    assert classify_compute(util, temp) == expected


@pytest.mark.parametrize(
    ("watts", "expected"),
    [
        (0.0, "idle"),
        (0.19, "idle"),
        (0.2, "nominal"),
        (1.99, "nominal"),
        (2.0, "elevated"),
        (4.99, "elevated"),
        (5.0, "critical"),
        (12.5, "critical"),
    ],
)
def test_classify_ane_boundaries(watts: float, expected: str) -> None:
    assert classify_ane(watts) == expected


@pytest.mark.parametrize(
    ("pressure", "swap_gb", "expected"),
    [
        (0.0, 0.0, "idle"),
        (49.9, 0.0, "idle"),
        (50.0, 0.0, "nominal"),
        (69.9, 0.0, "nominal"),
        (40.0, 0.1, "nominal"),
        (40.0, 0.5, "nominal"),
        (70.0, 0.0, "elevated"),
        (84.9, 0.0, "elevated"),
        (30.0, 0.51, "elevated"),
        (85.0, 0.0, "critical"),
        (30.0, 2.0, "critical"),
        (92.0, 4.5, "critical"),
    ],
)
def test_classify_memory_boundaries(
    pressure: float, swap_gb: float, expected: str
) -> None:
    assert classify_memory(pressure, swap_gb) == expected


@pytest.mark.parametrize(
    ("read_mb_s", "write_mb_s", "expected"),
    [
        (0.0, 0.0, "idle"),
        (10.0, 9.9, "idle"),
        (20.0, 0.0, "nominal"),
        (250.0, 249.9, "nominal"),
        (500.0, 0.0, "elevated"),
        (1000.0, 999.9, "elevated"),
        (2000.0, 0.0, "critical"),
        (1500.0, 1200.0, "critical"),
    ],
)
def test_classify_ssd_boundaries(
    read_mb_s: float, write_mb_s: float, expected: str
) -> None:
    assert classify_ssd(read_mb_s, write_mb_s) == expected


@pytest.mark.parametrize(
    ("read_mb_s", "write_mb_s", "expected"),
    [
        (0.0, 0.0, "idle"),
        (0.5, 0.49, "idle"),
        (1.0, 0.0, "nominal"),
        (12.0, 12.9, "nominal"),
        (25.0, 0.0, "elevated"),
        (50.0, 49.9, "elevated"),
        (100.0, 0.0, "critical"),
        (80.0, 40.0, "critical"),
    ],
)
def test_classify_network_boundaries(
    read_mb_s: float, write_mb_s: float, expected: str
) -> None:
    assert classify_network(read_mb_s, write_mb_s) == expected
