"""One test per row-level rule in data-notes §A, fed through LiveState as feed lines."""

import math

import pytest

from app.pipeline.clean import normalise_ts
from app.pipeline.live import LiveState
from tests.lines import ON_SITE, T0, cleaned, detection, live_state, next_step, status


@pytest.fixture
def live() -> LiveState:
    return live_state()


@pytest.mark.parametrize(
    "line",
    [
        '{"type":"detection","sensor":"tower-w","msg_id":"w-1","track_id":"W-1","ts":1792890197081,"lat":48.31,"lon',
        "not json",
        "[1, 2]",
        '{"type": "weather"}',
    ],
)
def test_skips_and_counts_unparseable_lines(live: LiveState, line: str) -> None:  # 1
    live.ingest(line)
    assert live.counters.unparseable == 1
    assert live.picture.objects == () and live.now_ms is None


def test_blank_lines_are_ignored(live: LiveState) -> None:
    live.ingest("  \n")
    assert live.counters.lines == 0 and live.counters.unparseable == 0


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (T0, (T0, False)),
        (1_792_889_857.512, (1_792_889_857_512, True)),  # 2: rf-2 after its reboot
        (1_792_889_857_512.4, (1_792_889_857_512, False)),  # float ms
        (None, None),
        ("1792889400000", None),
        (True, None),
        (float("nan"), None),
        (-1, None),
    ],
)
def test_normalise_ts(value: object, expected: tuple[int, bool] | None) -> None:
    assert normalise_ts(value) == expected


def test_float_seconds_become_integer_ms(live: LiveState) -> None:  # 2
    live.ingest(status(ts=1_792_889_858_000))  # a tower starts the clock: rf-2 cannot
    live.ingest(detection(sensor="rf-2", track_id="RF-2-1", ts=1_792_889_857.512, cls="drone", pos_sigma_m=8.0))
    live.ingest(status(sensor="rf-2", ts=1_792_889_858.5))
    [obj] = next_step(live)
    assert obj.last_seen_ms == 1_792_889_857_512
    assert live.counters.ts_seconds == 2


def test_a_dropped_row_does_not_count_as_a_seconds_repair(live: LiveState) -> None:  # 2
    live.ingest(detection(sensor="rf-2", ts=1_792_889_857.512, cls="drone", lat=None))
    live.ingest(status(sensor="rf-2", ts=1_792_889_858.0, state=""))
    assert (live.counters.invalid, live.counters.ts_seconds) == (2, 0)


@pytest.mark.parametrize(
    "line",
    [
        detection(lat=None),  # missing lat
        detection(lat=float("nan")),  # json.dumps writes NaN, as the feed does
        detection(lat="48.31"),
        detection(lat=True),
        detection(ts=None),
        detection(cls="helicopter"),
        detection(rev="1"),
        detection(msg_id=""),
    ],
)
def test_drops_rows_without_a_valid_position_or_field(live: LiveState, line: str) -> None:  # 3
    live.ingest(line)
    assert live.picture.objects == ()
    assert live.counters.invalid == 1


def test_drops_a_position_off_site_either_way_round(live: LiveState) -> None:
    live.ingest(detection(lat=52.52, lon=13.40))  # Berlin
    assert live.picture.objects == ()
    assert live.counters.off_site == 1 and live.counters.swapped == 0


def test_swaps_lat_lon_back(live: LiveState) -> None:  # 4
    lat, lon = ON_SITE
    live.ingest(detection(lat=lon, lon=lat))
    [obj] = next_step(live)
    assert (obj.lat, obj.lon) == ON_SITE
    assert live.counters.swapped == 1


def test_keeps_the_first_valid_copy_of_a_msg_id(live: LiveState) -> None:  # 5
    live.ingest(detection("n-1", lat=None))  # broken copy first: dropped, so it must not claim the msg_id
    live.ingest(detection("n-1", lat=48.3101))  # first valid copy: kept
    live.ingest(detection("n-1", lat=48.3109))  # re-delivery: dropped
    [obj] = next_step(live)
    assert obj.lat == 48.3101
    assert (live.counters.invalid, live.counters.duplicates) == (1, 1)


def test_a_duplicate_is_forgotten_after_the_key_ttl(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    for minute in range(1, 7):  # the picture clock moves past the 5-minute TTL, in steps it accepts
        live.ingest(status(ts=T0 + minute * 60_000))
    live.ingest(detection("n-1", ts=T0))
    assert live.counters.duplicates == 0  # passes dedup again...
    assert live.picture.objects == () and live.counters.out_of_order == 1  # ...and the track store drops it as late


def test_a_higher_rev_replaces_the_latest_position(live: LiveState) -> None:  # 6
    live.ingest(detection("w-1", rev=0, lat=48.3101))
    live.ingest(detection("w-2", rev=1, lat=48.3102))  # new msg_id, same track and ts
    [obj] = next_step(live)
    assert obj.lat == 48.3102
    assert live.counters.superseded == 1


def test_a_lower_rev_arriving_after_a_higher_one_is_dropped(live: LiveState) -> None:  # 6
    live.ingest(detection("w-2", rev=1, lat=48.3102))
    live.ingest(detection("w-1", rev=0, lat=48.3101))
    [obj] = next_step(live)
    assert obj.lat == 48.3102
    assert live.counters.superseded == 1


def test_a_correction_of_an_older_ts_does_not_move_the_track_back(live: LiveState) -> None:  # 6 + 9
    live.ingest(detection("w-1", ts=T0, lat=48.3101))
    live.ingest(detection("w-2", ts=T0 + 1000, lat=48.3103))
    live.ingest(detection("w-3", ts=T0, rev=1, lat=48.3102))
    [obj] = next_step(live)
    assert obj.lat == 48.3103
    assert live.counters.superseded == 1 and live.counters.out_of_order == 1


def test_a_tower_detection_carries_its_error_ellipse() -> None:
    d = cleaned(detection(bearing_deg=40.0, range_m=600.0, range_sigma_m=4.0, bearing_sigma_deg=0.5))
    assert (d.bearing_deg, d.sigma_along_m) == (40.0, 4.0)
    assert d.sigma_across_m == pytest.approx(600.0 * math.radians(0.5))  # 5.24 m


def test_an_rf_detection_is_a_circle() -> None:
    d = cleaned(detection(sensor="rf-1", track_id="RF-1-1", pos_sigma_m=8.0))
    assert (d.bearing_deg, d.sigma_along_m, d.sigma_across_m) == (0.0, 8.0, 8.0)


@pytest.mark.parametrize(
    "line",
    [
        detection(range_sigma_m=None),
        detection(range_sigma_m=0),
        detection(bearing_sigma_deg=-0.5),
        detection(range_m=float("nan")),
        detection(bearing_deg="40"),
        detection(pos_sigma_m=0),
        detection(pos_sigma_m=True),
    ],
)
def test_drops_a_detection_without_a_usable_accuracy(live: LiveState, line: str) -> None:
    live.ingest(line)
    assert live.counters.invalid == 1 and live.now_ms is None  # dropped before it could set the clock


def test_a_row_dropped_for_its_accuracy_is_not_counted_as_swapped(live: LiveState) -> None:
    lat, lon = ON_SITE
    live.ingest(detection(lat=lon, lon=lat, range_sigma_m=0))
    assert (live.counters.invalid, live.counters.swapped) == (1, 0)
