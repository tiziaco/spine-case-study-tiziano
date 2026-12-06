"""LiveState: ordering within a track (#9), expiry and track ID reuse (#13), the clock, reconnects."""

import pytest

from app.pipeline.clean import Counters, Detection
from app.pipeline.live import LiveState
from app.pipeline.tracks import TrackStore
from tests.lines import SITE_CENTRE, T0, TIMEOUT_MS, detection, status


@pytest.fixture
def live() -> LiveState:
    return LiveState(SITE_CENTRE, TIMEOUT_MS)


def test_a_late_message_never_moves_a_track_backwards(live: LiveState) -> None:
    live.ingest(detection("n-2", ts=T0 + 1000, lat=48.3102))
    live.ingest(detection("n-1", ts=T0, lat=48.3101))  # older, delivered later
    [obj] = live.objects()
    assert (obj.lat, obj.last_seen_ms) == (48.3102, T0 + 1000)
    assert live.counters.out_of_order == 1


def test_the_clock_is_the_latest_sensor_time_and_never_goes_back(live: LiveState) -> None:
    live.ingest(detection("n-2", ts=T0 + 1000))
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + 2000))
    assert live.now_ms == T0 + 2000


def test_one_object_per_sensor_track_for_now(live: LiveState) -> None:
    live.ingest(detection("n-1", sensor="tower-n", track_id="N-0001"))
    live.ingest(detection("e-1", sensor="tower-e", track_id="E-0001"))
    objects = live.objects()
    assert [o.sensors for o in objects] == [("tower-e",), ("tower-n",)]
    assert objects[0].id != objects[1].id


def test_a_silent_track_expires(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + TIMEOUT_MS))  # silent exactly the timeout: still there
    assert len(live.objects()) == 1
    live.ingest(status(ts=T0 + TIMEOUT_MS + 1000))
    assert live.objects() == []
    assert live.counters.expired == 1


def test_a_reused_track_id_starts_a_new_object(live: LiveState) -> None:
    # W-0101: a person until ~589 s, silent 51 s, then back 1.3 km away as a vehicle (data-notes #13).
    live.ingest(detection("w-1", sensor="tower-w", track_id="W-0101", ts=T0, cls="person"))
    [before] = live.objects()
    live.ingest(detection("w-2", sensor="tower-w", track_id="W-0101", ts=T0 + 51_000, cls="vehicle", lat=48.3010))
    [after] = live.objects()
    assert after.id != before.id
    assert (after.object_class, after.lat) == ("vehicle", 48.3010)
    assert live.counters.expired == 1


def test_the_store_itself_refuses_to_extend_a_silent_track() -> None:
    # LiveState sweeps silent tracks about once a second; between two sweeps, update() checks on its own.
    counters = Counters()
    store = TrackStore(TIMEOUT_MS, counters)
    store.update(Detection("tower-w", "w-1", "W-0101", T0, 48.31, 11.91, "person", 0), now_ms=T0)
    later = T0 + TIMEOUT_MS + 1
    store.update(Detection("tower-w", "w-2", "W-0101", later, 48.30, 11.91, "vehicle", 0), now_ms=later)
    [track] = store.tracks()
    assert (track.object_class, track.id) == ("vehicle", f"tower-w:W-0101:{T0 + TIMEOUT_MS + 1}")
    assert counters.expired == 1


def test_a_new_stream_connection_starts_a_fresh_picture_on_its_first_line(live: LiveState) -> None:
    live.stream_connected()
    live.ingest(detection("n-1", ts=T0 + 60_000))
    live.stream_disconnected()
    assert live.connected is False and len(live.objects()) == 1  # the last picture stays until reconnect

    live.stream_connected()  # e.g. the replay server restarted its recording from the start
    assert (live.connected, live.connections, live.now_ms) == (True, 2, T0 + 60_000)  # nothing received yet
    live.ingest(detection("n-1", ts=T0))  # same msg_id, earlier ts: new data on the new connection
    [obj] = live.objects()
    assert obj.last_seen_ms == T0 and live.now_ms == T0
    assert live.counters.lines == 2  # counters are cumulative


def test_a_connection_that_sends_nothing_keeps_the_last_picture(live: LiveState) -> None:
    # The replay server accepts connections after the recording ends and closes them without data.
    live.stream_connected()
    live.ingest(detection("n-1", ts=T0))
    live.stream_disconnected()
    live.stream_connected()
    live.stream_disconnected()
    assert len(live.objects()) == 1 and live.now_ms == T0


def test_a_detection_older_than_the_timeout_does_not_revive_an_expired_track(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + TIMEOUT_MS + 1000))  # swept
    live.ingest(detection("n-2", ts=T0 + 500))  # delivered very late
    assert live.objects() == []
    assert live.counters.out_of_order == 1


@pytest.mark.parametrize("line", [status(ts=T0 + 61_000), detection("n-2", ts=T0 + 61_000)])
def test_a_ts_far_ahead_of_the_clock_is_dropped(live: LiveState, line: str) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(line)  # a broken sensor clock, not a gap: one bad ts must not move the clock
    assert live.now_ms == T0 and len(live.objects()) == 1
    assert live.counters.future_ts == 1
    live.ingest(status(ts=T0 + 60_000))  # up to 60 s ahead is accepted
    assert live.now_ms == T0 + 60_000
