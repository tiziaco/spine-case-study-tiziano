import os
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[2] / "data"  # the provided site.geojson, sensors.json

# Set before the app is imported: get_settings() is cached.
os.environ["APP_DATABASE_URL"] = "sqlite+aiosqlite://"  # in-memory
os.environ["APP_INGEST_ENABLED"] = "false"
os.environ["APP_STATIC_DIR"] = "/nonexistent"  # never serve a local UI build in tests
os.environ["APP_DATA_DIR"] = str(DATA_DIR)  # independent of the working directory

from collections.abc import AsyncIterator  # noqa: E402

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    # ASGITransport does not run the lifespan, so run it here.
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            yield c


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return DATA_DIR
