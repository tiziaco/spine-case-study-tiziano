from typing import Literal

from pydantic import BaseModel

from app.pipeline.clean import ObjectClass  # one definition: the pipeline checks it, the API serves it

Position = tuple[float, float]  # [lon, lat], GeoJSON order


class PolygonGeometry(BaseModel):
    """A GeoJSON Polygon: the first ring is the outline, any further ring is a hole."""

    type: Literal["Polygon"]
    coordinates: list[list[Position]]


class ZoneOut(BaseModel):
    id: str
    name: str
    alarm_classes: list[ObjectClass]
    buffer_m: float
    geometry: PolygonGeometry
    buffer_geometry: PolygonGeometry | None  # zone plus buffer, already in WGS84; null without a buffer


class SensorOut(BaseModel):
    id: str
    kind: Literal["camera", "rf"]
    name: str
    lat: float
    lon: float


class SiteOut(BaseModel):
    timezone: str
    zones: list[ZoneOut]
    sensors: list[SensorOut]
