from pydantic import BaseModel

from app.schemas.site import ObjectClass


class PictureObjectOut(BaseModel):
    id: str
    object_class: ObjectClass
    lat: float
    lon: float
    sensors: list[str]  # contributing sensors
    last_seen_ms: int  # picture-clock time of its latest detection, epoch ms; never after at_ms


class PictureOut(BaseModel):
    """The live picture: GET /api/snapshot, and the payload of the 1 Hz `tracks` SSE event."""

    at_ms: int | None  # the whole second of the picture clock the picture was built on; null before the first
    objects: list[PictureObjectOut]
