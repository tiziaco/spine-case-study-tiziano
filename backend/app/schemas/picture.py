from pydantic import BaseModel

from app.schemas.site import ObjectClass


class PictureObjectOut(BaseModel):
    id: str
    object_class: ObjectClass
    lat: float
    lon: float
    sensors: list[str]  # contributing sensors
    last_seen_ms: int  # sensor time, epoch ms


class PictureOut(BaseModel):
    """The live picture: GET /api/snapshot, and the payload of the 1 Hz `tracks` SSE event."""

    at_ms: int | None  # the picture clock (latest sensor time processed); null before the first message
    objects: list[PictureObjectOut]
