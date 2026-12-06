import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.config import get_settings
from app.db.engine import check_connection, create_engine, create_session_factory
from app.exceptions.base import ServiceError
from app.exceptions.handlers import (
    global_exception_handler,
    service_exception_handler,
    validation_exception_handler,
)
from app.models import Base
from app.runtime.broadcaster import Broadcaster
from app.services.site import site_service

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    engine = create_engine(settings.database_url)
    await check_connection(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)  # no migrations: two tables, created on start

    app.state.session_factory = create_session_factory(engine)
    # Static site, loaded once. The same zones will go to LiveState, so map and alarm check share one set of shapes.
    zones = site_service.load_zones(settings.data_dir)
    app.state.site = site_service.site_out(settings.data_dir, zones)
    app.state.broadcaster = Broadcaster()
    app.state.changed_alarms = set()  # ids of alarms committed but not yet published (see the ticker)

    # Next: app.state.live = LiveState.load(settings), and the ingest + ticker tasks when ingest_enabled.
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Site picture", lifespan=lifespan)

    # Most specific first.
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(ServiceError, service_exception_handler)
    app.add_exception_handler(Exception, global_exception_handler)

    app.include_router(api_router)  # /api/*

    # Last: a mount at "/" catches every path the routes above did not match.
    # Skipped when the folder is missing, so development and tests need no frontend build.
    if settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="ui")

    return app


app = create_app()
