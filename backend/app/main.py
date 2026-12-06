import asyncio
import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.config import get_settings
from app.db.engine import (
    SchemaMismatchError,
    check_connection,
    check_schema,
    create_engine,
    create_session_factory,
)
from app.db.session import transaction
from app.exceptions.base import ServiceError
from app.exceptions.handlers import (
    global_exception_handler,
    service_exception_handler,
    validation_exception_handler,
)
from app.logs import setup_logging
from app.models import Base
from app.pipeline.live import LiveState
from app.runtime.broadcaster import Broadcaster
from app.runtime.ingest import run_ingest
from app.runtime.ticker import run_ticker
from app.services.alarms import alarm_service
from app.services.site import site_service

setup_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    engine = create_engine(settings.database_url)
    await check_connection(engine)
    async with engine.begin() as conn:
        # No migrations: two tables, created on start. A file from an older version is refused, not migrated.
        await conn.run_sync(Base.metadata.create_all)
    try:
        await check_schema(engine, Base.metadata)
    except SchemaMismatchError:
        await engine.dispose()
        raise

    app.state.session_factory = create_session_factory(engine)
    # A fresh picture: the alarms the last run left open are only in SQLite. Nothing is published, no browser is
    # connected yet; each reads GET /api/alarms on connect.
    async with transaction(app.state.session_factory) as session:
        if interrupted := await alarm_service.interrupt_open(session):
            logger.info("alarms_interrupted", extra={"count": interrupted})
    # Static site, loaded once. The same zones go to LiveState, so map and alarm check share one set of shapes.
    zones = site_service.load_zones(settings.data_dir)
    app.state.site = site_service.site_out(settings.data_dir, zones)
    app.state.live = LiveState(
        site_centre=site_service.centre(app.state.site),
        track_timeout_ms=round(settings.track_timeout_s * 1000),
        gate_airborne_m=settings.correlation_gate_airborne_m,
        gate_ground_m=settings.correlation_gate_ground_m,
        fusion_fresh_ms=round(settings.fusion_fresh_s * 1000),
        untrusted_clock_sensors=settings.untrusted_clock_sensors,
        clock_quorum=settings.clock_quorum,
        id_token=secrets.token_hex(4),  # makes object and alarm ids unique across restarts: `<token>-<n>`
        zones=zones,
        alarm_open_checks=settings.alarm_open_checks,
        alarm_close_checks=settings.alarm_close_checks,
        pictures_kept=settings.history_window_s,  # one picture per second: the window in seconds
        sensors=[sensor.id for sensor in app.state.site.sensors],
        sensor_silent_ms=round(settings.sensor_silent_s * 1000),
    )
    app.state.broadcaster = Broadcaster()
    app.state.changed_alarms = set()  # ids of alarms committed but not yet published (see the ticker)

    tasks: list[asyncio.Task] = []
    if settings.ingest_enabled:
        tasks = [
            asyncio.create_task(run_ingest(settings, app.state.live), name="ingest"),
            asyncio.create_task(run_ticker(settings, app.state), name="ticker"),
        ]
        for task in tasks:
            task.add_done_callback(log_task_exit)
    yield
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    await engine.dispose()


def log_task_exit(task: asyncio.Task) -> None:
    """Both tasks loop forever, so any exit other than shutdown is a bug: make it loud, never silent."""
    if task.cancelled():
        return
    if (error := task.exception()) is not None:
        logger.error("task_failed", exc_info=error, extra={"task": task.get_name()})
    else:
        logger.error("task_exited", extra={"task": task.get_name()})


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Site picture", lifespan=lifespan)

    # Most specific first. Starlette types every handler as taking any Exception, but only calls each one with
    # the type it is registered for: the narrower signatures are safe, so pyright's error is silenced.
    app.add_exception_handler(RequestValidationError, validation_exception_handler)  # pyright: ignore[reportArgumentType]
    app.add_exception_handler(ServiceError, service_exception_handler)  # pyright: ignore[reportArgumentType]
    app.add_exception_handler(Exception, global_exception_handler)

    app.include_router(api_router)  # /api/*

    # Last: a mount at "/" catches every path the routes above did not match.
    # Skipped when the folder is missing, so development and tests need no frontend build.
    if settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="ui")

    return app


app = create_app()
