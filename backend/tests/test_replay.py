"""The whole recording through LiveState, synchronously, in arrival order. Runs in under a second."""

import itertools
from dataclasses import asdict, dataclass
from pathlib import Path

import pytest

from app.pipeline.alarms import AlarmChange
from app.pipeline.clean import Counters, distance_m
from app.pipeline.health import SensorHealth
from app.pipeline.live import LiveState, Picture
from app.pipeline.zones import Zone, zones_at
from app.services.site import site_service
from tests.lines import SENSORS, T0, live_state, sensor_state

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
    copies: dict[int, dict]  # a plain-value copy of each, taken at the step that built it: catches a rewrite
    rf2_lines: int  # lines from rf-2...
    rf2_moves: int  # ...and how many of them moved the picture clock
    raised: dict[str, int]  # alarm id -> the second of the step that first queued it
    changes: list[SensorHealth]  # every sensor change, as the ingest task would log them


@pytest.fixture(scope="module")
def replayed(data_dir: Path) -> Replayed:
    zones = site_service.load_zones(data_dir)
    centre = site_service.centre(site_service.site_out(data_dir, zones))
    live = live_state(site_centre=centre, zones=zones, clock_quorum=2)  # as decided (config.py)
    pictures: dict[int, Picture] = {}
    copies: dict[int, dict] = {}
    raised: dict[str, int] = {}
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
            second = (kept.at_ms - T0) // 1000
            pictures[second] = kept
            copies[second] = asdict(kept)
            for change in live.pending_alarm_changes():  # nothing is dropped here: every alarm ever raised
                raised.setdefault(change.alarm_id, second)
    return Replayed(live, zones, centre, pictures, copies, rf2_lines, rf2_moves, raised, live.take_sensor_changes())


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
    assert c.no_clock == 0  # the first two tower heartbeats start the clock before any detection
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


ALARMS = [  # the "Done when" table: zone, class, opened and closed in seconds into the replay, reason
    ("restricted-core", "drone", 131, 153, "left"),
    ("restricted-core", "drone", 301, 320, "left"),
    ("restricted-core", "person", 394, 457, "left"),
    ("restricted-core", "person", 538, 600, "lost"),
    ("fuel-store", "person", 555, 648, "left"),
    ("north-approach", "drone", 676, 700, "left"),
    ("north-approach", "drone", 810, 829, "left"),
    ("north-approach", "drone", 950, 967, "left"),
]


def alarms(replayed: Replayed) -> list[AlarmChange]:
    return sorted(replayed.live.pending_alarm_changes(), key=lambda a: a.opened_at_ms)


def test_exactly_the_eight_alarms(replayed: Replayed) -> None:
    got = [(a.zone_id, a.object_class, a.opened_at_ms, a.closed_at_ms, a.close_reason) for a in alarms(replayed)]
    assert got == [(z, c, T0 + o * 1000, T0 + x * 1000, reason) for z, c, o, x, reason in ALARMS]


def test_each_alarm_is_raised_two_seconds_after_it_opened(replayed: Replayed) -> None:
    assert [replayed.raised[a.alarm_id] for a in alarms(replayed)] == [opened + 2 for _, _, opened, _, _ in ALARMS]


def test_each_alarm_is_on_the_object_of_its_stay(replayed: Replayed) -> None:
    for a, (zone_id, cls, opened, _, _) in zip(alarms(replayed), ALARMS, strict=True):
        assert [a.object_id] == inside(replayed, zone_id, cls, opened)


def test_no_alarm_for_the_near_misses_or_the_classes_no_zone_lists(replayed: Replayed) -> None:
    # The drone hovering in the hole (1011–1089 s) and the one passing north-approach (1023–1045 s).
    assert all(a.opened_at_ms < T0 + 1_000_000 for a in alarms(replayed))
    assert {a.object_class for a in alarms(replayed)} == {"drone", "person"}


def test_a_drone_with_no_rf_lists_towers_only(replayed: Replayed) -> None:
    by_opened = {(a.opened_at_ms - T0) // 1000: a.sensors for a in alarms(replayed)}
    assert by_opened[676] == by_opened[810] == ("tower-e", "tower-n", "tower-w")
    assert {"rf-1", "rf-2"} <= set(by_opened[950])


def test_the_last_900_pictures_are_saved_one_per_second(replayed: Replayed) -> None:
    live = replayed.live
    newest = live.picture.at_ms
    assert newest is not None and live.saved_at(newest) is live.picture
    assert live.oldest_at_ms == newest - 899_000  # 900 saves, 1 s apart


def test_a_saved_picture_equals_the_picture_built_at_its_second(replayed: Replayed) -> None:
    live = replayed.live
    kept = 0
    for second, copy in replayed.copies.items():
        saved = live.saved_at(T0 + second * 1000)
        if T0 + second * 1000 < live.oldest_at_ms:
            assert saved is None  # older than the 900 kept
        else:
            assert saved is not None and asdict(saved) == copy
            kept += 1
    assert kept == 900


@pytest.mark.parametrize("second", range(899, 908))  # tower-s delivers late here (data-notes)
def test_late_lines_never_change_a_saved_picture(replayed: Replayed, second: int) -> None:
    saved = replayed.live.saved_at(T0 + second * 1000)
    assert saved is not None and saved.at_ms == T0 + second * 1000
    assert asdict(saved) == replayed.copies[second]


SENSOR_CHANGES = [  # the "Done when" table: step second, sensor, state, since (whole second)
    (455, "rf-2", "silent", 449),
    (456, "rf-2", "booting", 456),
    (458, "rf-2", "ok", 458),
    (905, "tower-s", "silent", 899),
    (908, "tower-s", "ok", 908),
    (1116, "tower-e", "silent", 1110),
    (1156, "tower-e", "ok", 1156),
]


def test_exactly_the_seven_sensor_changes(replayed: Replayed) -> None:
    got, state = [], dict.fromkeys(SENSORS, "ok")
    for second, picture in replayed.pictures.items():
        assert [h.sensor for h in picture.sensors] == list(SENSORS)
        for h in picture.sensors:
            if h.state != state[h.sensor]:
                state[h.sensor] = h.state
                got.append((second, h.sensor, h.state, (h.since_ms - T0) // 1000))
    assert got == SENSOR_CHANGES  # and so no other sensor is silent or booting at any second


def test_the_changes_to_log_are_the_same_seven(replayed: Replayed) -> None:
    got = [(c.sensor, c.state, (c.since_ms - T0) // 1000) for c in replayed.changes]
    assert got == [(sensor, state, since) for _, sensor, state, since in SENSOR_CHANGES]


def test_the_saved_pictures_around_tower_e_going_silent(replayed: Replayed) -> None:
    def tower_e(second: int) -> str:
        saved = replayed.live.saved_at(T0 + second * 1000)
        assert saved is not None and saved.at_ms == T0 + second * 1000
        return sensor_state(saved, "tower-e").state

    assert (tower_e(1100), tower_e(1130)) == ("ok", "silent")


def test_the_recording_names_no_sensor_the_site_does_not_list(replayed: Replayed) -> None:
    assert replayed.live.counters.unknown_sensor == 0
