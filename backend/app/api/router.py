from fastapi import APIRouter

from app.api.routes import alarms, events, health, site, snapshot

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router, tags=["health"])
api_router.include_router(events.router, tags=["events"])
api_router.include_router(site.router, tags=["site"])
api_router.include_router(snapshot.router, tags=["picture"])
api_router.include_router(alarms.router, tags=["alarms"])
