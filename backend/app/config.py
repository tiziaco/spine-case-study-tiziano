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
    # A track silent this long (sensor time) is dropped, so a reused track ID starts fresh (data-notes #13).
    # Placeholder, not tuned: above the worst delivery lag (~5.5 s), below the 51 s before W-0101 is reused.
    track_timeout_s: float = 10.0
    ingest_enabled: bool = True  # off in API tests


@lru_cache
def get_settings() -> Settings:
    return Settings()
