import json
from pathlib import Path

import pytest
from pyproj import Geod
from shapely.geometry import Point

from app.pipeline.zones import Zone, build_zones, zones_at

GEOD = Geod(ellps="WGS84")  # test points are placed by true ground distance, independent of the code's projection

# From data/site.geojson.
HOLE_CENTRE = (48.3110396, 11.91854815)  # (lat, lon), inside restricted-core's inner ring
RESTRICTED_CORE_RING = (48.3100, 11.9155)  # inside restricted-core, outside the hole
NORTH_APPROACH_NORTH_EDGE = (48.3163455, 11.9172)  # middle of its northern edge
FUEL_STORE_NORTH_EDGE = (48.3142771, 11.9249518)


@pytest.fixture(scope="module")
def zones(data_dir: Path) -> list[Zone]:
    return build_zones(json.loads((data_dir / "site.geojson").read_text()))


def north_of(point: tuple[float, float], metres: float) -> tuple[float, float]:
    lat, lon = point
    lon2, lat2, _ = GEOD.fwd(lon, lat, 0, metres)
    return lat2, lon2


def ids(zones: list[Zone]) -> list[str]:
    return [zone.id for zone in zones]


def test_loads_the_three_zones(zones: list[Zone]) -> None:
    assert ids(zones) == ["restricted-core", "fuel-store", "north-approach"]
    assert {z.id: z.buffer_m for z in zones} == {"restricted-core": 0, "fuel-store": 0, "north-approach": 75}
    assert {z.id: z.alarm_classes for z in zones}["north-approach"] == {"drone"}


def test_only_north_approach_has_a_buffer(zones: list[Zone]) -> None:
    assert {z.id: z.buffered is not None for z in zones} == {
        "restricted-core": False,
        "fuel-store": False,
        "north-approach": True,
    }


def test_a_point_in_the_hole_is_outside_the_zone(zones: list[Zone]) -> None:
    assert zones_at(zones, *HOLE_CENTRE) == []
    assert ids(zones_at(zones, *RESTRICTED_CORE_RING)) == ["restricted-core"]


@pytest.mark.parametrize(("metres", "inside"), [(50, True), (100, False)])
def test_north_approach_buffer_is_75_m(zones: list[Zone], metres: float, inside: bool) -> None:
    lat, lon = north_of(NORTH_APPROACH_NORTH_EDGE, metres)
    assert ids(zones_at(zones, lat, lon)) == (["north-approach"] if inside else [])

    # The buffer sent to the map agrees with the one the check uses.
    north_approach = next(z for z in zones if z.id == "north-approach")
    assert north_approach.buffered is not None
    assert north_approach.buffered.contains(Point(lon, lat)) is inside


def test_a_zone_without_a_buffer_ends_at_its_edge(zones: list[Zone]) -> None:
    assert ids(zones_at(zones, *north_of(FUEL_STORE_NORTH_EDGE, -5))) == ["fuel-store"]
    assert zones_at(zones, *north_of(FUEL_STORE_NORTH_EDGE, 5)) == []


def test_an_unknown_alarm_class_fails_at_startup(data_dir: Path) -> None:
    geojson = json.loads((data_dir / "site.geojson").read_text())
    geojson["features"][0]["properties"]["alarm_classes"] = ["drone", "drones"]
    with pytest.raises(ValueError, match="unknown alarm class 'drones'"):
        build_zones(geojson)
