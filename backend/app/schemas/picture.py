from typing import Literal

from pydantic import BaseModel

from app.schemas.site import ObjectClass


class PictureObjectOut(BaseModel):
    id: str
    object_class: ObjectClass
    lat: float
    lon: float
    sensors: list[str]  # contributing sensors
    fresh_sensors: list[str]  # sensors with a track on it updated in the last 3 s (fusion_fresh_s)
    last_seen_ms: int  # picture-clock time of its latest detection, epoch ms; never after at_ms


class SensorHealthOut(BaseModel):
    sensor: str
    state: Literal["ok", "booting", "silent"]
    since_ms: int  # picture clock: when the sensor entered this state


class PictureOut(BaseModel):
    """A picture: the live one (GET /api/snapshot, the 1 Hz `tracks` SSE event), or the saved one at T
    (GET /api/snapshot?at=)."""

    at_ms: int | None  # the whole second of the picture clock the picture was built on; null when there is none
    oldest_at_ms: int | None  # the oldest saved picture: the left end of the timeline; null when none is saved
    objects: list[PictureObjectOut]
    sensors: list[SensorHealthOut]  # one per sensor in sensors.json; empty when there is no picture
