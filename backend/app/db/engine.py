from pathlib import Path

from sqlalchemy import MetaData, event, inspect, make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine


def create_engine(database_url: str) -> AsyncEngine:
    _ensure_sqlite_dir(database_url)
    engine = create_async_engine(database_url)

    @event.listens_for(engine.sync_engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")  # off by default in SQLite
        cur.execute("PRAGMA journal_mode=WAL")  # readers don't block the writer
        cur.execute("PRAGMA busy_timeout=5000")  # wait 5s on a lock instead of failing
        cur.close()

    return engine


async def check_connection(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))


class SchemaMismatchError(RuntimeError):
    pass


async def check_schema(engine: AsyncEngine, metadata: MetaData) -> None:
    """Refuse a database whose tables differ from the models. `create_all` makes missing tables but never changes
    an existing one, and there are no migrations: a file from an older version would fail on its first query."""
    async with engine.connect() as conn:
        found = await conn.run_sync(
            lambda sync: {name: {c["name"] for c in inspect(sync).get_columns(name)} for name in metadata.tables}
        )
    for name, table in metadata.tables.items():
        if differ := found[name] ^ set(table.columns.keys()):
            names = ", ".join(sorted(differ))
            raise SchemaMismatchError(
                f"Table '{name}' in the database does not match the code (columns differ: {names}). "
                "The file was made by an older version. Delete it and start again: "
                "`make clean` in development, `make reset` for Docker."
            )


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


def _ensure_sqlite_dir(database_url: str) -> None:
    """SQLite creates the file but not its folder (e.g. ./var on a fresh checkout)."""
    database = make_url(database_url).database
    if database and database != ":memory:":
        Path(database).parent.mkdir(parents=True, exist_ok=True)
