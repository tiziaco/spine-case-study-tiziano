from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="APP_")

    stream_url: str = "http://127.0.0.1:8700/stream"
    database_url: str = "sqlite+aiosqlite:///./var/app.db"
    data_dir: Path = Path("../data")  # site.geojson, sensors.json; relative to backend/ in dev
    static_dir: Path = Path("static")  # the exported UI; absent in dev and tests
    history_window_s: int = 900  # the timeline's 15 minutes
    tick_interval_s: float = 1.0  # SSE publish + alarm persist cadence
    # A track silent this long (picture clock) is dropped, so a reused track ID starts fresh (data-notes #13).
    # Decided: 1.6 s above the worst first-copy lag (8.4 s), far below the 51 s before W-0101 is reused.
    track_timeout_s: float = 10.0
    # Correlation gates, DECISIONS.md "How detections from several sensors become one object".
    correlation_gate_airborne_m: float = 150.0  # drone, bird
    correlation_gate_ground_m: float = 50.0  # person, vehicle, unknown
    fusion_fresh_s: float = 3.0  # a track updated this recently counts towards its object's position (same entry)
    # Sensors whose clock never moves the picture clock, DECISIONS.md "Which clock drives the picture".
    # Set as a JSON list: APP_UNTRUSTED_CLOCK_SENSORS='["rf-2"]'; '[]' trusts every sensor.
    untrusted_clock_sensors: frozenset[str] = frozenset({"rf-2"})
    # Trusted sensors that must agree within 60 s before the clock starts, at process start and on each feed
    # reconnect: one broken clock cannot start it (same entry). 1 lets the first trusted line start it.
    clock_quorum: int = 2
    # A sensor with no message of any kind for this long (picture clock) is silent, DECISIONS.md "What the operator
    # sees when a sensor goes silent". The longest normal gap in the recording is 2.3 s.
    sensor_silent_s: float = 5.0
    # Alarm rules, DECISIONS.md "When an alarm opens" and "When an alarm closes": consecutive 1 s checks.
    alarm_open_checks: int = 3  # inside, to open
    alarm_close_checks: int = 5  # outside, to close as `left`
    ingest_enabled: bool = True  # off in API tests


@lru_cache
def get_settings() -> Settings:
    return Settings()
