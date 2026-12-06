import os
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[2] / "data"  # the provided site.geojson, sensors.json

# Set before the app is imported: get_settings() is cached.
os.environ["APP_DATABASE_URL"] = "sqlite+aiosqlite://"  # in-memory
os.environ["APP_INGEST_ENABLED"] = "false"
os.environ["APP_STATIC_DIR"] = "/nonexistent"  # never serve a local UI build in tests
os.environ["APP_DATA_DIR"] = str(DATA_DIR)  # independent of the working directory
os.environ["APP_CLOCK_QUORUM"] = "1"  # one trusted line starts the clock, as in tests/lines.py live_state()

from collections.abc import AsyncIterator  # noqa: E402

import httpx  # noqa: E402
import pytest  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker  # noqa: E402

from app.db.engine import create_engine, create_session_factory  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    # ASGITransport does not run the lifespan, so run it here.
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            yield c


@pytest.fixture
async def session_factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """A fresh in-memory database with every table, without the app."""
    engine = create_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield create_session_factory(engine)
    await engine.dispose()


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return DATA_DIR
