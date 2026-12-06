"""Zone geometry: build the zones with their buffers in metres, answer point-in-zone.

Buffers are distances in metres, so they are built in a metric CRS (UTM 32N, which covers the site),
then projected back to WGS84 for drawing. Point-in-zone runs in the same metric CRS, against the same
prepared shape: the map and the alarm check draw the line in the same place. Building and checking
stay in one module so they cannot disagree on the CRS. No file access: the caller passes parsed GeoJSON.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field

import shapely
from pyproj import Transformer
from shapely.geometry import Polygon, shape

from app.pipeline.clean import ObjectClass, is_object_class

METRIC_CRS = "EPSG:32632"  # UTM zone 32N: 6°E–12°E, the site is at 11.9°E

# always_xy: (lon, lat) in, (x, y) out, the GeoJSON order, whatever the CRS's own axis order is.
_TO_METRIC = Transformer.from_crs("EPSG:4326", METRIC_CRS, always_xy=True)
_TO_WGS84 = Transformer.from_crs(METRIC_CRS, "EPSG:4326", always_xy=True)


@dataclass(frozen=True, slots=True)
class Zone:
    id: str
    name: str
    alarm_classes: frozenset[ObjectClass]
    buffer_m: float
    geometry: Polygon  # WGS84, as in site.geojson; an inner ring is a hole, not part of the zone
    buffered: Polygon | None  # WGS84, zone plus its buffer; None without a buffer
    area_m: Polygon = field(repr=False)  # UTM 32N, zone plus buffer, prepared: what point-in-zone tests


def build_zones(geojson: dict) -> list[Zone]:
    """Zones from a parsed site.geojson. Runs once at startup: bad site config fails here, not on a detection."""
    return [_build_zone(feature) for feature in geojson["features"]]


def zones_at(zones: Iterable[Zone], lat: float, lon: float) -> list[Zone]:
    """The zones containing a WGS84 point, buffer included, holes excluded. A point on the edge is inside."""
    x, y = _TO_METRIC.transform(lon, lat)  # once per point, not once per zone
    return [zone for zone in zones if shapely.intersects_xy(zone.area_m, x, y)]


def _build_zone(feature: dict) -> Zone:
    props = feature["properties"]
    geometry = shape(feature["geometry"])
    if not isinstance(geometry, Polygon) or not geometry.is_valid:
        raise ValueError(f"zone {props['id']}: expected a valid Polygon, got {geometry.geom_type}")

    buffer_m = float(props.get("buffer_m") or 0)
    area_m = _project(geometry, _TO_METRIC)
    buffered = None
    if buffer_m > 0:
        area_m = area_m.buffer(buffer_m)  # also shrinks any hole by the same distance
        buffered = _project(area_m, _TO_WGS84)
    shapely.prepare(area_m)  # in place: later point checks take microseconds

    return Zone(
        id=props["id"],
        name=props["name"],
        alarm_classes=frozenset(_alarm_class(props["id"], c) for c in props["alarm_classes"]),
        buffer_m=buffer_m,
        geometry=geometry,
        buffered=buffered,
        area_m=area_m,
    )


def _alarm_class(zone_id: str, value: object) -> ObjectClass:
    if not is_object_class(value):
        raise ValueError(f"zone {zone_id}: unknown alarm class {value!r}")
    return value


def _project(geometry: Polygon, transformer: Transformer) -> Polygon:
    # interleaved=False: pyproj gets all x and all y as two arrays, one call per geometry. The types-shapely stub
    # types every transformation as f(coords) -> coords, even with interleaved=False, where shapely calls f(x, y).
    return shapely.transform(geometry, transformer.transform, interleaved=False)  # pyright: ignore[reportCallIssue, reportArgumentType]
