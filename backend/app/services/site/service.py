"""The static site: zones (site.geojson), sensors and timezone (sensors.json).

Runs once at startup, in the lifespan. Sync on purpose: two small local files, no DB, nothing to await.
The lifespan loads the zones once and hands the same objects to the API view and the pipeline, so the map
and the alarm check use one set of shapes.
"""

import json
from pathlib import Path

from shapely.geometry import mapping

from app.pipeline.clean import LatLon
from app.pipeline.zones import Zone, build_zones
from app.schemas.site import PolygonGeometry, SensorOut, SiteOut, ZoneOut


class SiteService:
    @staticmethod
    def load_zones(data_dir: Path) -> list[Zone]:
        return build_zones(json.loads((data_dir / "site.geojson").read_text()))

    @staticmethod
    def site_out(data_dir: Path, zones: list[Zone]) -> SiteOut:
        config = json.loads((data_dir / "sensors.json").read_text())
        return SiteOut(
            timezone=config["site"]["timezone"],
            zones=[_zone_out(zone) for zone in zones],
            sensors=[SensorOut.model_validate(sensor) for sensor in config["sensors"]],  # extra fields ignored
        )

    @staticmethod
    def centre(site: SiteOut) -> LatLon:
        """The mean sensor position: what the cleaner measures "on site" from. Not a geometric centre."""
        return (
            sum(s.lat for s in site.sensors) / len(site.sensors),
            sum(s.lon for s in site.sensors) / len(site.sensors),
        )


def _zone_out(zone: Zone) -> ZoneOut:
    return ZoneOut(
        id=zone.id,
        name=zone.name,
        alarm_classes=sorted(zone.alarm_classes),
        buffer_m=zone.buffer_m,
        geometry=PolygonGeometry.model_validate(mapping(zone.geometry)),
        buffer_geometry=PolygonGeometry.model_validate(mapping(zone.buffered)) if zone.buffered else None,
    )


site_service = SiteService()
