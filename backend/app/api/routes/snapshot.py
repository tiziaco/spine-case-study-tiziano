from fastapi import APIRouter

from app.api.deps import Live
from app.schemas.picture import PictureOut
from app.services.picture import picture_service

router = APIRouter()


@router.get("/snapshot")
async def snapshot(live: Live) -> PictureOut:
    """The live picture. A client reads it on connect and on every reconnect, then follows `tracks` events."""
    return picture_service.live(live)
