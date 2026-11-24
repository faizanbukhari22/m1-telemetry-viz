from app.contracts import LoadTier


def classify_compute(utilization_pct: float, temp_c: float | None = None) -> LoadTier:
    """Classify CPU cluster or GPU load tier based on utilization and temperature.

    | Tier     | Rule                              |
    |----------|-----------------------------------|
    | critical | >= 85% util or >= 85°C            |
    | elevated | 60-84% util or > 75°C             |
    | nominal  | 15-59% util                       |
    | idle     | < 15% util                        |
    """
    if utilization_pct >= 85.0 or (temp_c is not None and temp_c >= 85.0):
        return "critical"
    if utilization_pct >= 60.0 or (temp_c is not None and temp_c > 75.0):
        return "elevated"
    if utilization_pct >= 15.0:
        return "nominal"
    return "idle"


def classify_ane(power_watts: float) -> LoadTier:
    """Classify Apple Neural Engine (ANE) load tier based on power draw.

    | Tier     | Rule           |
    |----------|----------------|
    | critical | >= 5.0W        |
    | elevated | 2.0-4.9W       |
    | nominal  | 0.2-1.9W       |
    | idle     | < 0.2W         |
    """
    if power_watts >= 5.0:
        return "critical"
    if power_watts >= 2.0:
        return "elevated"
    if power_watts >= 0.2:
        return "nominal"
    return "idle"


def classify_memory(pressure_pct: float, swap_used_gb: float) -> LoadTier:
    """Classify Unified Memory tier based on pressure percentage and swap usage.

    | Tier     | Rule                                       |
    |----------|--------------------------------------------|
    | critical | >= 85% pressure or >= 2.0 GB swap          |
    | elevated | 70-84% pressure or > 0.5 GB swap           |
    | nominal  | 50-69% pressure (or > 0 swap <= 0.5 GB)    |
    | idle     | < 50% pressure & 0 swap                    |
    """
    if pressure_pct >= 85.0 or swap_used_gb >= 2.0:
        return "critical"
    if pressure_pct >= 70.0 or swap_used_gb > 0.5:
        return "elevated"
    if pressure_pct >= 50.0 or swap_used_gb > 0.0:
        return "nominal"
    return "idle"


def classify_ssd(read_mb_s: float, write_mb_s: float) -> LoadTier:
    """Classify NVMe SSD I/O tier based on combined read + write throughput (MB/s).

    | Tier     | Rule              |
    |----------|-------------------|
    | critical | >= 2,000 MB/s     |
    | elevated | 500-1,999 MB/s    |
    | nominal  | 20-499 MB/s       |
    | idle     | < 20 MB/s         |
    """
    total = max(0.0, read_mb_s) + max(0.0, write_mb_s)
    if total >= 2000.0:
        return "critical"
    if total >= 500.0:
        return "elevated"
    if total >= 20.0:
        return "nominal"
    return "idle"


def classify_network(read_mb_s: float, write_mb_s: float) -> LoadTier:
    """Classify Network I/O tier based on combined rx + tx throughput (MB/s).

    | Tier     | Rule            |
    |----------|-----------------|
    | critical | >= 100 MB/s     |
    | elevated | 25-99 MB/s      |
    | nominal  | 1-24 MB/s       |
    | idle     | < 1 MB/s        |
    """
    total = max(0.0, read_mb_s) + max(0.0, write_mb_s)
    if total >= 100.0:
        return "critical"
    if total >= 25.0:
        return "elevated"
    if total >= 1.0:
        return "nominal"
    return "idle"
