from fastapi import APIRouter

from app.api.routes import events, health, site

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router, tags=["health"])
api_router.include_router(events.router, tags=["events"])
api_router.include_router(site.router, tags=["site"])
