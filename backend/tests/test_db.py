"""The schema check: a database file made by an older version is refused at start, not migrated."""

import pytest
from sqlalchemy import text

from app.db.engine import SchemaMismatchError, check_schema, create_engine
from app.models import Base
from tests.lines import OLD_ALARM_TABLE


async def test_the_tables_create_all_makes_pass_the_check() -> None:
    engine = create_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await check_schema(engine, Base.metadata)
    await engine.dispose()


async def test_a_database_from_before_the_two_columns_is_refused() -> None:
    engine = create_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.execute(text(OLD_ALARM_TABLE))
        await conn.run_sync(Base.metadata.create_all)  # makes `ack`, leaves the old `alarm` as it is
    with pytest.raises(SchemaMismatchError, match="close_reason, sensors") as refused:
        await check_schema(engine, Base.metadata)
    assert "make clean" in str(refused.value) and "make reset" in str(refused.value)
    await engine.dispose()
