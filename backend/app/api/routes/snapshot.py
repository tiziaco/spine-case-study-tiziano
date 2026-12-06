from fastapi import APIRouter

from app.api.deps import Live
from app.schemas.picture import PictureOut
from app.services.picture import picture_service

router = APIRouter()


@router.get("/snapshot")
async def snapshot(live: Live, at: int | None = None) -> PictureOut:
    """The live picture. A client reads it on connect and on every reconnect, then follows `tracks` events.
    With `at`: the saved picture at or before it, with its own `at_ms`."""
    if at is None:
        return picture_service.live(live)
    return picture_service.at(live, at)
