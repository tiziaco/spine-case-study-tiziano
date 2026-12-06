"""The whole recording through LiveState, synchronously, in arrival order. Runs in under a second."""

import itertools
from dataclasses import dataclass
from pathlib import Path

import pytest

from app.pipeline.clean import Counters, distance_m
from app.pipeline.live import LiveState, Picture
from app.pipeline.zones import Zone, zones_at
from app.services.site import site_service
from tests.lines import T0, live_state

STAYS = [  # data-notes, the intrusion table: zone, class, first and last second inside
    ("restricted-core", "drone", 131, 152),
    ("restricted-core", "drone", 301, 319),
    ("restricted-core", "person", 394, 456),
    ("restricted-core", "person", 538, 599),
    ("fuel-store", "person", 555, 647),
    ("north-approach", "drone", 676, 699),
    ("north-approach", "drone", 810, 828),
    ("north-approach", "drone", 950, 966),
]


@dataclass(frozen=True)
class Replayed:
    live: LiveState
    zones: list[Zone]
    centre: tuple[float, float]
    pictures: dict[int, Picture]  # one per step, by seconds into the replay
    rf2_lines: int  # lines from rf-2...
    rf2_moves: int  # ...and how many of them moved the picture clock


@pytest.fixture(scope="module")
def replayed(data_dir: Path) -> Replayed:
    zones = site_service.load_zones(data_dir)
    centre = site_service.centre(site_service.site_out(data_dir, zones))
    live = live_state(site_centre=centre)
    pictures: dict[int, Picture] = {}
    kept, rf2_lines, rf2_moves = live.picture, 0, 0
    for raw in (data_dir / "replay.txt").read_text().splitlines():
        message = raw.partition("\t")[2]  # <arrival seconds>\t<message>, as the replay server sends it
        before = live.now_ms
        live.ingest(message)
        if '"sensor":"rf-2"' in message:
            rf2_lines += 1
            rf2_moves += live.now_ms != before
        if live.picture is not kept:  # a step ran: the picture is replaced whole
            kept = live.picture
            assert kept.at_ms is not None
            pictures[(kept.at_ms - T0) // 1000] = kept
    return Replayed(live, zones, centre, pictures, rf2_lines, rf2_moves)


def inside(replayed: Replayed, zone_id: str, cls: str, second: int) -> list[str]:
    """Ids of the objects of a class inside a zone, in the picture of that second."""
    return [
        o.id
        for o in replayed.pictures[second].objects
        if o.object_class == cls and zone_id in {z.id for z in zones_at(replayed.zones, o.lat, o.lon)}
    ]


def test_counters_match_the_clean_set_table(replayed: Replayed) -> None:
    c: Counters = replayed.live.counters
    # data-notes §A: 64,434 lines, 3 unparseable (#1), 60,856 detections, 3,575 heartbeats.
    assert (c.lines, c.unparseable, c.detections, c.statuses) == (64_434, 3, 60_856, 3_575)
    # The clean-set table, step by step.
    assert c.detections - c.invalid == 60_853  # drop rows without a position (#3)
    assert c.swapped == 42  # swap lat/lon back (#4)
    assert c.detections - c.invalid - c.duplicates == 59_706  # first valid copy of each msg_id (#5)
    assert c.detections - c.invalid - c.duplicates - c.superseded == 59_704  # highest rev (#6)
    assert c.off_site == 0
    assert c.no_clock == 0  # a tower's heartbeat starts the clock before rf-2 sends anything
    assert c.ts_seconds == 825  # rf-2 after its reboot (#2)


def test_every_object_stays_on_site(replayed: Replayed) -> None:
    # A swapped frame left in place would put an object ~4,000 km away (#4).
    furthest_m = max(distance_m(replayed.centre, (o.lat, o.lon)) for p in replayed.pictures.values() for o in p.objects)
    assert furthest_m < 2_000


def test_the_picture_ends_at_the_end_of_the_recording(replayed: Replayed) -> None:
    now_ms = replayed.live.now_ms
    assert now_ms is not None and now_ms - T0 == pytest.approx(1_200_000, abs=5_000)


def test_one_picture_per_second_of_picture_clock(replayed: Replayed) -> None:
    at = [p.at_ms for p in replayed.pictures.values()]
    assert at[0] == T0 and {b - a for a, b in itertools.pairwise(at)} == {1000}
    assert len(at) == pytest.approx(1200, abs=5)


def test_rf_2_never_moves_the_clock(replayed: Replayed) -> None:
    assert replayed.rf2_lines > 1000 and replayed.rf2_moves == 0


@pytest.mark.parametrize(("zone_id", "cls", "first", "last"), STAYS)
def test_each_stay_is_one_object_inside_the_zone_every_second(
    replayed: Replayed, zone_id: str, cls: str, first: int, last: int
) -> None:
    per_second = [inside(replayed, zone_id, cls, s) for s in range(first, last + 1)]
    assert all(len(ids) == 1 for ids in per_second)
    assert len({ids[0] for ids in per_second}) == 1


@pytest.mark.parametrize(
    ("zone_id", "first", "last"), [("restricted-core", 1011, 1089), ("north-approach", 1023, 1045)]
)
def test_the_near_miss_drones_are_never_inside(replayed: Replayed, zone_id: str, first: int, last: int) -> None:
    assert all(inside(replayed, zone_id, "drone", s) == [] for s in range(first, last + 1))


def test_about_470_objects(replayed: Replayed) -> None:
    ids = {o.id for p in replayed.pictures.values() for o in p.objects}
    assert len(ids) == pytest.approx(470, abs=15)  # a guide from the design's simulation, not an exact count
