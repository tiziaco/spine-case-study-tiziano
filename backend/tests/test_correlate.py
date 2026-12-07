"""Correlation and fusion on constructed tracks: which tracks are one object, and where that object is."""

import math

import pytest
from pyproj import Geod

from app.pipeline.clean import LatLon, distance_m
from app.pipeline.correlate import Correlator, fuse
from app.pipeline.tracks import Track
from tests.lines import ON_SITE, SITE_CENTRE, T0

GEOD = Geod(ellps="WGS84")  # test points are placed by true ground distance, independent of the code's plane
P = ON_SITE


def offset(point: LatLon, east_m: float, north_m: float) -> LatLon:
    lat, lon = point
    lon, lat, _ = GEOD.fwd(lon, lat, 90, east_m)
    lon, lat, _ = GEOD.fwd(lon, lat, 0, north_m)
    return lat, lon


def east_north(origin: LatLon, point: LatLon) -> tuple[float, float]:
    azimuth, _, d = GEOD.inv(origin[1], origin[0], point[1], point[0])
    return d * math.sin(math.radians(azimuth)), d * math.cos(math.radians(azimuth))


def track(
    sensor: str,
    position: LatLon,
    *,
    cls: str = "person",
    seen_ms: int = T0,
    track_id: str = "1",
    bearing_deg: float = 0.0,
    along: float = 5.0,
    across: float = 5.0,
) -> Track:
    lat, lon = position
    return Track(
        sensor=sensor,
        track_id=track_id,
        object_class=cls,  # pyright: ignore[reportArgumentType]
        lat=lat,
        lon=lon,
        ts=seen_ms,
        rev=0,
        seen_ms=seen_ms,
        bearing_deg=bearing_deg,
        sigma_along_m=along,
        sigma_across_m=across,
    )


def correlator() -> Correlator:
    return Correlator(SITE_CENTRE, gate_airborne_m=150, gate_ground_m=50, fresh_ms=3000, id_token="test")


def add(c: Correlator, tracks: list[Track], t: Track, now_ms: int = T0) -> str:
    tracks.append(t)
    c.assign(t, tracks, now_ms)
    return t.object_id


# Fresh sensors


def test_fresh_sensors_are_the_sensors_updated_in_the_last_3_s() -> None:
    c, tracks = correlator(), []
    add(c, tracks, track("tower-n", P, seen_ms=T0))
    add(c, tracks, track("tower-e", P, seen_ms=T0 + 2000), now_ms=T0 + 2000)
    [at_3_s] = c.objects(tracks, T0 + 3000)
    [at_4_s] = c.objects(tracks, T0 + 4000)
    [at_6_s] = c.objects(tracks, T0 + 6000)
    assert at_3_s.fresh_sensors == ("tower-e", "tower-n")  # 3 s exactly still counts
    assert (at_4_s.fresh_sensors, at_4_s.sensors) == (("tower-e",), ("tower-e", "tower-n"))
    assert (at_6_s.fresh_sensors, at_6_s.fresh) == ((), False)


def test_a_track_stamped_ahead_of_the_clock_is_fresh() -> None:  # rf-2 runs ahead
    c, tracks = correlator(), []
    add(c, tracks, track("rf-2", P, seen_ms=T0 + 3000))
    [obj] = c.objects(tracks, T0)
    assert obj.fresh_sensors == ("rf-2",) and obj.fresh


# Fusion


@pytest.mark.parametrize(("b1", "b2"), [(0.0, 90.0), (45.0, 135.0)])
def test_two_towers_at_right_angles_land_where_their_bearings_cross(b1: float, b2: float) -> None:
    def seen_at(bearing: float) -> Track:  # exact along its line of sight, 30 m off across it
        b = math.radians(bearing)
        return track("t", offset(P, 30 * math.cos(b), -30 * math.sin(b)), bearing_deg=bearing, along=2.0, across=30.0)

    assert distance_m(fuse([seen_at(b1), seen_at(b2)], SITE_CENTRE), P) < 0.5  # their plain average is 21 m off


def test_a_single_track_is_its_own_position() -> None:
    t = track("tower-n", (48.3101, 11.9181), bearing_deg=33.0, along=2.0, across=30.0)
    assert fuse([t], SITE_CENTRE) == (48.3101, 11.9181)


def test_an_rf_circle_against_a_tower_ellipse() -> None:
    tower = track("tower-n", P, bearing_deg=0.0, along=2.0, across=30.0)  # sure of north, unsure of east
    rf = track("rf-1", offset(P, 40, 40), along=20.0, across=20.0)
    east, north = east_north(P, fuse([tower, rf], SITE_CENTRE))
    assert east == pytest.approx(27.7, abs=0.5)  # 40 * (1/400) / (1/400 + 1/900)
    assert north == pytest.approx(0.4, abs=0.2)  # 40 * (1/400) / (1/400 + 1/4)


# Matching and objects


@pytest.mark.parametrize(
    ("cls", "metres", "joins"),
    [
        ("drone", 140, True),
        ("drone", 160, False),
        ("bird", 140, True),
        ("person", 40, True),
        ("person", 60, False),
        ("vehicle", 60, False),
        ("unknown", 60, False),
    ],
)
def test_a_track_joins_an_object_of_its_class_within_the_gate(cls: str, metres: float, joins: bool) -> None:
    c, tracks = correlator(), []
    first = add(c, tracks, track("tower-n", P, cls=cls))
    second = add(c, tracks, track("tower-e", offset(P, metres, 0), cls=cls))
    assert (second == first) is joins


def test_a_different_class_never_joins() -> None:
    c, tracks = correlator(), []
    assert add(c, tracks, track("tower-n", P, cls="drone")) != add(c, tracks, track("tower-e", P, cls="bird"))


def test_a_second_track_from_the_same_sensor_starts_a_new_object() -> None:
    c, tracks = correlator(), []  # two people 2.5 m apart stay two
    one = add(c, tracks, track("tower-n", P, track_id="1"))
    two = add(c, tracks, track("tower-n", offset(P, 2.5, 0), track_id="2"))
    assert one != two


def test_the_nearest_object_wins() -> None:
    c, tracks = correlator(), []
    add(c, tracks, track("tower-n", P, track_id="1"))
    near = add(c, tracks, track("tower-n", offset(P, 30, 0), track_id="2"))
    assert add(c, tracks, track("tower-e", offset(P, 20, 0))) == near  # 10 m against 20 m


def test_a_track_stays_with_its_object_after_moving_away() -> None:
    c, tracks = correlator(), []
    add(c, tracks, track("tower-n", P))
    east = track("tower-e", P)
    add(c, tracks, east)
    east.lat, east.lon = offset(P, 0, 500)
    [obj] = c.objects(tracks, T0 + 1000)
    assert obj.sensors == ("tower-e", "tower-n")


def test_an_object_ends_with_its_last_track() -> None:
    c, tracks = correlator(), []
    n, e = track("tower-n", P), track("tower-e", P)
    first = add(c, tracks, n)
    add(c, tracks, e)
    tracks.remove(n)
    assert [(o.id, o.sensors) for o in c.objects(tracks, T0 + 1000)] == [(first, ("tower-e",))]
    tracks.remove(e)
    assert c.objects(tracks, T0 + 2000) == ()
    assert add(c, tracks, track("tower-n", P), now_ms=T0 + 2000) != first  # a new object, never the old id


def test_a_track_that_changes_class_stays_and_the_object_keeps_its_class() -> None:
    c, tracks = correlator(), []
    first = add(c, tracks, track("tower-n", P, cls="unknown"))
    east = track("tower-e", P, cls="unknown")
    add(c, tracks, east)
    east.object_class = "person"
    [obj] = c.objects(tracks, T0 + 1000)
    assert (obj.object_class, obj.sensors) == ("unknown", ("tower-e", "tower-n"))
    assert add(c, tracks, track("tower-s", P, cls="person"), now_ms=T0 + 1000) != first


def test_ids_carry_the_token_and_never_repeat() -> None:
    c, tracks = correlator(), []
    assert add(c, tracks, track("tower-n", P)) == "test-1"
    assert add(c, tracks, track("tower-n", offset(P, 500, 0), track_id="2")) == "test-2"
    assert [o.id for o in c.objects(tracks, T0 + 1000)] == ["test-1", "test-2"]  # creation order
    c.clear()  # a feed reconnect
    assert add(c, [], track("tower-n", P)) == "test-3"


def test_an_object_with_no_fresh_track_holds_its_position_and_can_still_be_joined() -> None:
    c, tracks = correlator(), []
    first = add(c, tracks, track("tower-n", P, seen_ms=T0 - 7000))  # delivered 7 s late: never fresh
    [obj] = c.objects(tracks, T0 + 1000)
    assert (obj.lat, obj.lon, obj.last_seen_ms) == (*P, T0 - 7000)  # its own position
    east = track("tower-e", offset(P, 20, 0), seen_ms=T0 + 2000)
    assert add(c, tracks, east, now_ms=T0 + 2000) == first  # matched against the held position
    [obj] = c.objects(tracks, T0 + 3000)
    assert (obj.lat, obj.lon) == (east.lat, east.lon)  # only the fresh track moves it


def test_an_object_is_fresh_while_a_track_was_updated_in_the_last_3_s() -> None:
    c, tracks = correlator(), []
    add(c, tracks, track("tower-n", P, seen_ms=T0))
    [at_3_s] = c.objects(tracks, T0 + 3000)
    [at_4_s] = c.objects(tracks, T0 + 4000)
    assert (at_3_s.fresh, at_4_s.fresh) == (True, False)
