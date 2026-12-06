"""The process starting again on the same database file: open alarms are interrupted, an older file is refused."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.db.engine import SchemaMismatchError, create_engine
from app.db.session import transaction
from app.main import app
from app.services.alarms import alarm_service
from tests.lines import OLD_ALARM_TABLE, T0, alarm_change


@pytest.fixture
def file_database(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """The app's database on a file, so a second lifespan opens what the first one wrote."""
    path = tmp_path / "app.db"
    monkeypatch.setenv("APP_DATABASE_URL", f"sqlite+aiosqlite:///{path}")
    get_settings.cache_clear()
    yield path
    monkeypatch.undo()
    get_settings.cache_clear()


async def test_a_restart_closes_the_open_alarm_as_interrupted_and_keeps_its_ack(file_database) -> None:
    async with app.router.lifespan_context(app):
        async with transaction(app.state.session_factory) as session:
            await alarm_service.apply_change(session, alarm_change(last_seen_at_ms=T0 + 5000))
        async with transaction(app.state.session_factory) as session:
            await alarm_service.acknowledge(session, "test-a1", "Tiziano", T0 + 6000)

    async with app.router.lifespan_context(app):  # the process starts again on the same file
        async with transaction(app.state.session_factory) as session:
            [alarm] = await alarm_service.get_many(session, ["test-a1"])
        assert (alarm.closed_at_ms, alarm.close_reason) == (T0 + 5000, "interrupted")
        assert (alarm.ack.operator, alarm.ack.acked_at_ms) == ("Tiziano", T0 + 6000)
        assert app.state.changed_alarms == set()  # nothing to publish: no browser is connected yet


async def test_the_app_refuses_to_start_on_a_database_from_an_older_version(file_database) -> None:
    engine = create_engine(f"sqlite+aiosqlite:///{file_database}")
    async with engine.begin() as conn:
        await conn.execute(text(OLD_ALARM_TABLE))
    await engine.dispose()
    with pytest.raises(SchemaMismatchError, match="make clean"):
        async with app.router.lifespan_context(app):
            pass
