"""LiveState: ordering within a track (#9), expiry and track ID reuse (#13), the clock, the step, reconnects."""

import json

import pytest

from app.pipeline.health import SensorHealth
from app.pipeline.live import LiveState, Picture
from tests.lines import (
    ON_SITE,
    T0,
    TIMEOUT_MS,
    YARD,
    all_ok,
    detection,
    live_state,
    next_step,
    open_alarm,
    sensor_state,
    status,
)

RF2 = dict(sensor="rf-2", track_id="RF-2-1", cls="drone", pos_sigma_m=8.0)


@pytest.fixture
def live() -> LiveState:
    return live_state()


def test_a_late_message_never_moves_a_track_backwards(live: LiveState) -> None:
    live.ingest(detection("n-2", ts=T0 + 1000, lat=48.3102))
    live.ingest(detection("n-1", ts=T0, lat=48.3101))  # older, delivered later
    [obj] = next_step(live)
    assert (obj.lat, obj.last_seen_ms) == (48.3102, T0 + 1000)
    assert live.counters.out_of_order == 1


def test_the_clock_is_the_latest_sensor_time_and_never_goes_back(live: LiveState) -> None:
    live.ingest(detection("n-2", ts=T0 + 1000))
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + 2000))
    assert live.now_ms == T0 + 2000


def test_an_untrusted_sensor_never_moves_the_clock(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(detection("r-1", ts=T0 + 1900, **RF2))  # rf-2 runs about 1.9 s ahead (#8)
    live.ingest(status(sensor="rf-2", ts=T0 + 2500))
    assert live.now_ms == T0
    assert (live.counters.detections, live.counters.statuses) == (1, 2)  # still processed


def test_an_untrusted_first_line_is_skipped(live: LiveState) -> None:
    live.ingest(detection("r-1", ts=T0, **RF2))  # no clock yet, and rf-2 cannot start it
    live.ingest(status(sensor="rf-2", ts=T0))
    assert live.now_ms is None and live.picture == Picture(None, ())
    assert live.counters.no_clock == 1  # the detection; a heartbeat carries nothing to skip
    live.ingest(status(ts=T0))  # a tower starts the clock
    live.ingest(detection("r-1", ts=T0, **RF2))  # the same message again
    assert live.now_ms == T0 and live.counters.duplicates == 0  # the skipped copy did not claim the msg_id


def test_the_step_runs_when_the_clock_enters_a_new_second(live: LiveState) -> None:
    live.ingest(status(ts=T0 + 300))  # the first line steps at once, stamped on the whole second
    assert (live.picture.at_ms, live.picture.objects) == (T0, ())
    live.ingest(detection("n-1", ts=T0 + 400))
    live.ingest(status(ts=T0 + 900))  # same second: no step
    assert (live.picture.at_ms, live.picture.objects) == (T0, ())
    live.ingest(status(ts=T0 + 1200))
    assert live.picture.at_ms == T0 + 1000 and len(live.picture.objects) == 1


def test_a_step_sees_only_what_arrived_before_the_line_that_crossed_the_second(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(detection("n-1", ts=T0 + 1000))  # the step runs first, then the detection is applied
    assert (live.picture.at_ms, live.picture.objects) == (T0 + 1000, ())
    assert len(next_step(live)) == 1


def test_two_sensors_on_the_same_thing_are_one_object(live: LiveState) -> None:
    live.ingest(detection("n-1", sensor="tower-n", track_id="N-0001"))
    live.ingest(detection("e-1", sensor="tower-e", track_id="E-0001", bearing_deg=90.0))
    live.ingest(detection("s-1", sensor="tower-s", track_id="S-0001", cls="vehicle"))
    person, vehicle = next_step(live)
    assert (person.id, person.object_class, person.sensors) == ("test-1", "person", ("tower-e", "tower-n"))
    assert (person.lat, person.lon) == pytest.approx(ON_SITE, abs=1e-9)
    assert (vehicle.id, vehicle.sensors) == ("test-2", ("tower-s",))


def test_fusion_uses_only_tracks_updated_in_the_last_3_s_then_holds(live: LiveState) -> None:
    live.ingest(detection("n-1", sensor="tower-n", track_id="N-0001", ts=T0))
    live.ingest(detection("e-1", sensor="tower-e", track_id="E-0001", ts=T0))
    live.ingest(detection("e-2", sensor="tower-e", track_id="E-0001", ts=T0 + 4000, lat=48.3106))  # 11 m north
    live.ingest(status(ts=T0 + 5000))  # tower-n is 5 s old, tower-e 1 s
    [obj] = live.picture.objects
    assert (obj.lat, obj.sensors, obj.last_seen_ms) == (48.3106, ("tower-e", "tower-n"), T0 + 4000)
    live.ingest(status(ts=T0 + 8000))  # nothing fresh: the last fused position is held
    [held] = live.picture.objects
    assert (held.id, held.lat, held.lon) == (obj.id, obj.lat, obj.lon)


def test_last_seen_is_never_ahead_of_the_picture(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(detection("r-1", ts=T0 + 1900, **RF2))
    [obj] = next_step(live)
    assert obj.last_seen_ms == T0 and live.picture.at_ms == T0 + 1000


def test_an_object_first_seen_late_shows_at_its_own_position(live: LiveState) -> None:
    live.ingest(status(ts=T0 + 8000))
    live.ingest(detection("n-1", ts=T0 + 1000, lat=48.3107))  # delivered 7 s late: alive, never fresh
    [obj] = next_step(live)
    assert (obj.lat, obj.last_seen_ms) == (48.3107, T0 + 1000)
    live.ingest(status(ts=T0 + 12_000))
    assert live.picture.objects == ()


def test_a_clock_jump_runs_one_step_and_ends_what_went_silent(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    [before] = next_step(live)
    live.ingest(status(ts=T0 + 25_300))  # 25 s in one line, under the 60 s guard
    assert (live.picture.at_ms, live.picture.objects) == (T0 + 25_000, ()) and live.counters.expired == 1
    live.ingest(detection("n-2", ts=T0 + 25_400))
    [after] = next_step(live)
    assert after.id != before.id


def test_a_silent_track_expires(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + TIMEOUT_MS))  # silent exactly the timeout: still there
    assert len(live.picture.objects) == 1
    live.ingest(status(ts=T0 + TIMEOUT_MS + 1000))
    assert live.picture.objects == ()
    assert live.counters.expired == 1


def test_a_reused_track_id_starts_a_new_object(live: LiveState) -> None:
    # W-0101: a person until ~589 s, silent 51 s, then back 1.3 km away as a vehicle (data-notes #13).
    live.ingest(detection("w-1", sensor="tower-w", track_id="W-0101", ts=T0, cls="person"))
    [before] = next_step(live)
    live.ingest(detection("w-2", sensor="tower-w", track_id="W-0101", ts=T0 + 51_000, cls="vehicle", lat=48.3010))
    [after] = next_step(live)
    assert after.id != before.id
    assert (after.object_class, after.lat) == ("vehicle", 48.3010)
    assert live.counters.expired == 1


def test_a_new_stream_connection_starts_a_fresh_picture_on_its_first_line(live: LiveState) -> None:
    live.stream_connected()
    live.ingest(detection("n-1", ts=T0 + 60_000))
    [first] = next_step(live)
    live.stream_disconnected()
    assert live.connected is False and len(live.picture.objects) == 1  # the last picture stays until reconnect

    live.stream_connected()  # e.g. the replay server restarted its recording from the start
    assert (live.connected, live.connections, live.now_ms) == (True, 2, T0 + 61_000)  # nothing received yet
    assert live.picture.objects == (first,)
    live.ingest(detection("n-1", ts=T0))  # same msg_id, earlier ts: new data on the new connection
    assert (live.picture.at_ms, live.picture.objects) == (T0, ())
    [obj] = next_step(live)
    assert obj.last_seen_ms == T0 and obj.id != first.id
    assert live.counters.lines == 4  # counters are cumulative


def test_a_connection_that_sends_nothing_keeps_the_last_picture(live: LiveState) -> None:
    # The replay server accepts connections after the recording ends and closes them without data.
    live.stream_connected()
    live.ingest(detection("n-1", ts=T0))
    next_step(live)
    live.stream_disconnected()
    live.stream_connected()
    live.stream_disconnected()
    assert len(live.picture.objects) == 1 and live.now_ms == T0 + 1000


def test_a_detection_older_than_the_timeout_does_not_revive_an_expired_track(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(status(ts=T0 + TIMEOUT_MS + 1000))  # swept
    live.ingest(detection("n-2", ts=T0 + 500))  # delivered very late
    assert live.counters.out_of_order == 1
    assert next_step(live) == ()


@pytest.mark.parametrize(
    "line",
    [status(ts=T0 + 61_000), detection("n-2", ts=T0 + 61_000), detection("r-1", ts=T0 + 61_000, **RF2)],
)
def test_a_ts_far_ahead_of_the_clock_is_dropped(live: LiveState, line: str) -> None:
    live.ingest(detection("n-1", ts=T0))
    live.ingest(line)  # a broken sensor clock, not a gap: one bad ts must not move the clock
    assert live.now_ms == T0
    assert live.counters.future_ts == 1
    live.ingest(status(ts=T0 + 60_000))  # up to 60 s ahead is accepted
    assert live.now_ms == T0 + 60_000


@pytest.fixture
def quorum() -> LiveState:
    return live_state(clock_quorum=2)  # the decided value; the other tests start the clock with one line


def test_the_clock_starts_when_two_trusted_sensors_agree(quorum: LiveState) -> None:
    quorum.ingest(status(ts=T0 + 300))
    assert quorum.now_ms is None and quorum.picture == Picture(None, ())
    quorum.ingest(status(sensor="rf-2", ts=T0 + 400))  # an untrusted clock does not count
    assert quorum.now_ms is None
    quorum.ingest(status(sensor="tower-e", ts=T0))
    # the later of the two; the step runs
    assert quorum.now_ms == T0 + 300 and (quorum.picture.at_ms, quorum.picture.objects) == (T0, ())
    assert quorum.saved_at(T0) is quorum.picture


def test_a_detection_before_the_clock_starts_is_skipped(quorum: LiveState) -> None:
    quorum.ingest(detection("n-1", ts=T0))
    assert quorum.counters.no_clock == 1
    quorum.ingest(status(sensor="tower-e", ts=T0))  # tower-n's time counts: the clock starts
    assert quorum.now_ms == T0
    quorum.ingest(detection("n-1", ts=T0))  # the same message again
    assert quorum.counters.duplicates == 0  # the skipped copy did not claim the msg_id
    assert len(next_step(quorum)) == 1


def test_one_broken_clock_cannot_start_the_clock(quorum: LiveState) -> None:
    broken = T0 + 3_600_000  # an hour ahead
    quorum.ingest(status(ts=broken))
    quorum.ingest(status(sensor="tower-e", ts=T0))  # 60 s or more apart: no agreement
    assert quorum.now_ms is None
    quorum.ingest(status(sensor="tower-s", ts=T0 + 500))
    assert quorum.now_ms == T0 + 500
    quorum.ingest(status(ts=broken + 2000))  # the broken clock's next line: too far ahead, dropped
    assert quorum.now_ms == T0 + 500 and quorum.counters.future_ts == 1


def test_a_broken_first_line_after_a_reconnect_leaves_no_save_ahead(quorum: LiveState) -> None:
    quorum.ingest(status(ts=T0))
    quorum.ingest(status(sensor="tower-e", ts=T0))
    quorum.stream_disconnected()
    quorum.stream_connected()
    quorum.ingest(status(ts=T0 + 3_600_000))  # resets the picture, cannot start the clock alone
    assert quorum.now_ms is None and quorum.picture == Picture(None, ())
    quorum.ingest(status(sensor="tower-e", ts=T0 + 30_000))
    quorum.ingest(status(sensor="tower-s", ts=T0 + 30_000))
    assert quorum.picture.at_ms == T0 + 30_000
    next_step(quorum)
    assert quorum.saved_at(T0 + 3_600_000) is quorum.picture  # saving goes on: nothing was saved an hour ahead


@pytest.fixture
def guarded() -> LiveState:
    return live_state(zones=YARD)


def test_three_checks_inside_a_zone_queue_one_open_alarm(guarded: LiveState) -> None:
    change = open_alarm(guarded)
    assert (change.alarm_id, change.zone_id, change.object_id) == ("test-a1", "yard", guarded.picture.objects[0].id)
    assert (change.opened_at_ms, change.last_seen_at_ms, change.closed_at_ms) == (T0 + 1000, T0 + 2000, None)


def test_one_detection_inside_a_zone_queues_no_alarm(guarded: LiveState) -> None:
    guarded.ingest(detection("n-1", ts=T0))  # one frame in the yard, then only heartbeats
    for s in range(1, 6):
        guarded.ingest(status(ts=T0 + s * 1000))  # the steps at 1, 2 and 3 s see a fresh position
    assert guarded.pending_alarm_changes() == []


def test_the_pending_store_keeps_the_latest_change_per_alarm(guarded: LiveState) -> None:
    open_alarm(guarded)
    guarded.ingest(detection("n-4", ts=T0 + 4000))  # the step at 4 s sees the detection of 3 s
    [change] = guarded.pending_alarm_changes()
    assert change.last_seen_at_ms == T0 + 3000


def test_a_change_replaced_while_it_was_being_committed_stays_pending(guarded: LiveState) -> None:
    committed = open_alarm(guarded)
    guarded.ingest(detection("n-4", ts=T0 + 4000))  # a newer change, queued during the ticker's await
    guarded.drop_alarm_change(committed)
    [newer] = guarded.pending_alarm_changes()
    assert newer.last_seen_at_ms == T0 + 3000
    guarded.drop_alarm_change(newer)
    assert guarded.pending_alarm_changes() == []


def test_a_rejected_change_is_dropped_and_counted(guarded: LiveState) -> None:
    guarded.drop_alarm_change(open_alarm(guarded), rejected=True)
    assert guarded.pending_alarm_changes() == [] and guarded.counters.alarm_changes_rejected == 1


def test_a_feed_reconnect_interrupts_the_open_alarm_on_its_first_line(guarded: LiveState) -> None:
    guarded.drop_alarm_change(open_alarm(guarded))  # as if the ticker had stored it
    guarded.stream_disconnected()
    guarded.stream_connected()
    assert guarded.pending_alarm_changes() == []  # nothing until the connection delivers a line
    guarded.ingest(status(ts=T0))
    [closed] = guarded.pending_alarm_changes()
    assert (closed.alarm_id, closed.closed_at_ms, closed.close_reason) == ("test-a1", T0 + 2000, "interrupted")
    guarded.drop_alarm_change(closed)
    assert open_alarm(guarded).alarm_id == "test-a2"  # still there: a new alarm, on a new object


def test_a_connection_that_sends_nothing_interrupts_nothing(guarded: LiveState) -> None:
    guarded.drop_alarm_change(open_alarm(guarded))
    guarded.stream_disconnected()
    guarded.stream_connected()
    guarded.stream_disconnected()
    assert guarded.pending_alarm_changes() == []


def at_ms_of_save(live: LiveState, at_ms: int) -> int | None:
    """The time of the saved picture at or before `at_ms`."""
    picture = live.saved_at(at_ms)
    return None if picture is None else picture.at_ms


def test_a_new_live_state_has_no_saved_picture(live: LiveState) -> None:
    assert live.oldest_at_ms is None and live.saved_at(T0) is None


def test_each_step_saves_its_picture(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    first = live.picture
    live.ingest(detection("n-1", ts=T0 + 400))  # same second: no step, no save
    next_step(live)
    assert live.saved_at(T0) is first and live.saved_at(T0 + 1000) is live.picture
    assert live.oldest_at_ms == T0


def test_a_time_between_two_saves_returns_the_earlier_one(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(status(ts=T0 + 5000))  # a clock jump runs one step: saves at 0 s and 5 s only
    asked = (-1, 0, 4999, 5000, 60_000)
    assert [at_ms_of_save(live, T0 + ms) for ms in asked] == [None, T0, T0, T0 + 5000, T0 + 5000]


def test_only_the_last_pictures_kept_are_saved() -> None:
    live = live_state(pictures_kept=3)
    live.ingest(status(ts=T0))
    for _ in range(4):
        next_step(live)  # saves at 0, 1, 2, 3 and 4 s
    assert live.oldest_at_ms == T0 + 2000 and live.saved_at(T0 + 1999) is None


def test_a_feed_reconnect_keeps_the_saved_pictures(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0))
    next_step(live)
    before = live.picture  # at 1 s, one object
    live.stream_disconnected()
    live.stream_connected()
    live.ingest(status(ts=T0 + 30_000))  # the first line resets the live picture, then steps at 30 s
    assert (live.picture.at_ms, live.picture.objects) == (T0 + 30_000, ())
    assert live.saved_at(T0 + 15_000) is before and before.at_ms == T0 + 1000  # in the gap: the last one before it
    assert live.oldest_at_ms == T0 and live.saved_at(T0 + 30_000) is live.picture


@pytest.mark.parametrize("first_ts", [T0 + 1300, T0 + 900])  # the second saved last, and the one before it
def test_a_reconnect_into_a_second_already_saved_adds_no_save(live: LiveState, first_ts: int) -> None:
    live.ingest(detection("n-1", ts=T0))
    next_step(live)
    before = live.picture  # at 1 s, one object
    live.stream_disconnected()
    live.stream_connected()
    live.ingest(status(ts=first_ts))
    # the live picture starts over
    assert (live.picture.at_ms, live.picture.objects) == (first_ts - first_ts % 1000, ())
    assert live.saved_at(T0 + 1000) is before  # the save does not
    live.ingest(status(ts=T0 + 2000))
    assert live.saved_at(T0 + 2000) is live.picture  # saving goes on with the next new second


def test_a_feed_that_starts_over_drops_the_saved_pictures(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0 + 60_000))
    next_step(live)  # saves at 60 s and 61 s
    live.stream_disconnected()
    live.stream_connected()  # the replay server restarted: its recording plays again from the start
    live.ingest(status(ts=T0))  # a minute behind the newest save
    assert live.oldest_at_ms == T0 and live.saved_at(T0 + 61_000) is live.picture  # only this run's picture
    next_step(live)
    assert live.saved_at(T0 + 1000) is live.picture  # and saving goes on


def test_a_reconnect_a_few_seconds_behind_keeps_the_saved_pictures(live: LiveState) -> None:
    live.ingest(detection("n-1", ts=T0 + 2000))
    live.ingest(status(ts=T0 + 2000 + TIMEOUT_MS))
    before = live.picture  # at 12 s, one object
    live.stream_disconnected()
    live.stream_connected()
    live.ingest(status(ts=T0 + 2000))  # a late line first: the clock starts the track timeout behind, no further
    assert live.oldest_at_ms == T0 + 2000 and live.saved_at(T0 + 2000 + TIMEOUT_MS) is before


# Sensor states


def test_every_sensor_is_ok_since_the_clock_started(live: LiveState) -> None:
    live.ingest(status(ts=T0 + 300))
    assert live.picture.at_ms == T0 and live.picture.sensors == all_ok(T0)  # the step's second, not after it


def test_a_sensor_that_never_sends_is_silent_5_s_after_the_start(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    for _ in range(4):
        next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "ok", T0)  # 4 s
    next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "silent", T0)


def test_a_sensor_that_keeps_sending_stays_ok(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    for _ in range(6):
        next_step(live)
    assert sensor_state(live.picture, "tower-n") == SensorHealth("tower-n", "ok", T0)


def test_a_booting_heartbeat_then_an_ok_one(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(status(sensor="tower-e", ts=T0 + 200, state="booting"))
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "ok", T0)  # no step yet
    next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "booting", T0 + 1000)
    live.ingest(status(sensor="tower-e", ts=T0 + 1200, state="ok"))
    next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "ok", T0 + 2000)


def test_a_silent_sensor_that_sends_a_detection_is_ok_again(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    for _ in range(5):
        next_step(live)
    live.ingest(detection("e-1", sensor="tower-e", track_id="E-0001", ts=T0 + 5200))
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "silent", T0)  # until the next step
    next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "ok", T0 + 6000)


@pytest.mark.parametrize(
    "line",
    [
        detection("e-1", sensor="tower-e", track_id="E-0001", ts=T0 + 100),  # a duplicate of the first line
        detection("e-2", sensor="tower-e", track_id="E-0001", ts=T0 + 4500, lat=None),  # no position
        status(sensor="tower-e", ts=T0 + 100_000),  # more than 60 s ahead
        json.dumps({"type": "status", "sensor": "tower-e", "ts": T0 + 4500}),  # a heartbeat with no state
        json.dumps({"type": "status", "sensor": "tower-e", "ts": T0 + 4500, "state": 7}),
    ],
)
def test_a_line_that_is_not_kept_still_counts_as_a_message(live: LiveState, line: str) -> None:
    live.ingest(detection("e-1", sensor="tower-e", track_id="E-0001", ts=T0 + 100))
    live.ingest(status(ts=T0 + 4500))
    live.ingest(line)  # heard at 4.5 s
    live.ingest(status(ts=T0 + 9000))  # without it tower-e was last heard at 0.1 s: silent
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "ok", T0)


@pytest.mark.parametrize(
    "line",
    [
        json.dumps({"type": "status", "sensor": "tower-e", "ts": T0 + 1200}),  # no state
        json.dumps({"type": "status", "sensor": "tower-e", "ts": T0 + 1200, "state": 7}),
    ],
)
def test_a_heartbeat_without_a_valid_state_keeps_the_last_one(live: LiveState, line: str) -> None:
    live.ingest(status(ts=T0))
    live.ingest(status(sensor="tower-e", ts=T0 + 200, state="booting"))
    next_step(live)
    live.ingest(line)
    next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "booting", T0 + 1000)


def test_a_sensor_the_site_does_not_list_gets_no_state_and_is_counted(live: LiveState) -> None:
    live.ingest(status(sensor="tower-x", ts=T0))  # used as today: it can start the clock
    assert live.counters.unknown_sensor == 1 and live.picture.sensors == all_ok(T0)


def test_a_sensor_field_that_is_not_text_does_not_raise(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(json.dumps({"type": "status", "sensor": ["tower-n"], "ts": T0, "state": "ok"}))
    assert (live.counters.invalid, live.counters.unknown_sensor) == (1, 0)


def test_a_feed_reconnect_starts_every_sensor_over(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    live.ingest(status(sensor="tower-e", ts=T0 + 200, state="booting"))
    for _ in range(6):
        next_step(live)  # booting from 1 s, silent at 6 s
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "silent", T0 + 200)
    live.stream_disconnected()
    live.stream_connected()
    assert sensor_state(live.picture, "tower-e").state == "silent"  # the last picture stays until a line arrives
    live.ingest(status(sensor="rf-2", ts=T0 + 60_000))  # resets the picture; rf-2 cannot start the clock
    assert live.picture == Picture(None, ())  # no states until the clock starts
    live.take_sensor_changes()
    live.ingest(status(ts=T0 + 60_000))
    assert live.picture.sensors == all_ok(T0 + 60_000)  # the booting report is forgotten
    assert SensorHealth("tower-e", "ok", T0 + 60_000) in live.take_sensor_changes()  # the log says so too
    for _ in range(5):
        next_step(live)
    assert sensor_state(live.picture, "tower-e") == SensorHealth("tower-e", "silent", T0 + 60_000)


def test_each_sensor_change_is_taken_once_in_order(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    assert live.take_sensor_changes() == []  # the first clock start is not a change
    for _ in range(5):
        next_step(live)
    silent = [SensorHealth(s, "silent", T0) for s in ("tower-e", "tower-s", "tower-w", "rf-1", "rf-2")]
    assert live.take_sensor_changes() == silent
    assert live.take_sensor_changes() == []


def test_when_every_trusted_sensor_stops_nobody_turns_silent_and_a_hole_flags_everyone_for_one_step() -> None:
    # An assumption, pinned (design: a hole in the whole feed gets no special handling).
    live = live_state(sensors=("tower-n", "tower-e", "rf-2"))
    live.ingest(status(sensor="tower-n", ts=T0))
    live.ingest(status(sensor="tower-e", ts=T0 + 100))
    for s in range(0, 10, 2):
        live.ingest(status(sensor="rf-2", ts=T0 + 200 + s * 1000))  # rf-2 goes on; it cannot move the clock
    assert live.now_ms == T0 + 100  # the clock stopped: no step runs
    assert [h.state for h in live.picture.sensors] == ["ok", "ok", "ok"]
    live.ingest(status(sensor="tower-n", ts=T0 + 8100))  # the feed is back 8 s later: one step, at 8 s
    assert live.picture.sensors == (
        SensorHealth("tower-n", "silent", T0),  # the sender too: a line is stamped after the step it runs
        SensorHealth("tower-e", "silent", T0 + 100),
        SensorHealth("rf-2", "silent", T0 + 100),  # stamped with the stopped clock
    )
    live.ingest(status(sensor="tower-e", ts=T0 + 8200))
    live.ingest(status(sensor="rf-2", ts=T0 + 8300))
    next_step(live)
    assert [(h.state, h.since_ms) for h in live.picture.sensors] == [("ok", T0 + 9000)] * 3


def test_a_line_is_stamped_with_the_clock_it_moved() -> None:
    live = live_state(sensors=("tower-n", "rf-1"))
    live.ingest(status(sensor="tower-n", ts=T0))
    live.ingest(status(sensor="rf-1", ts=T0 + 100))
    live.ingest(status(sensor="rf-1", ts=T0 + 8100))  # rf-1's only line for 2 s restarts the clock after a hole
    assert sensor_state(live.picture, "rf-1") == SensorHealth("rf-1", "silent", T0 + 100)
    live.ingest(status(sensor="tower-n", ts=T0 + 9000))
    assert sensor_state(live.picture, "rf-1") == SensorHealth("rf-1", "ok", T0 + 9000)  # one step, not two


def test_the_only_sensor_on_an_intruder_goes_silent(guarded: LiveState) -> None:
    open_alarm(guarded)  # tower-n sees a person in the yard at 0–3 s, then stops
    for s in range(4, 8):
        guarded.ingest(status(sensor="tower-e", ts=T0 + s * 1000))  # another tower keeps the clock moving
    assert sensor_state(guarded.picture, "tower-n").state == "ok"  # 4 s without a message
    guarded.ingest(status(sensor="tower-e", ts=T0 + 8000))
    assert sensor_state(guarded.picture, "tower-n") == SensorHealth("tower-n", "silent", T0 + 3000)
    [alarm] = guarded.pending_alarm_changes()
    assert len(guarded.picture.objects) == 1 and alarm.closed_at_ms is None  # no special handling: both go on
    for s in range(9, 14):
        guarded.ingest(status(sensor="tower-e", ts=T0 + s * 1000))
    assert len(guarded.picture.objects) == 1  # 10 s after its last detection: still held
    guarded.ingest(status(sensor="tower-e", ts=T0 + 14_000))
    [alarm] = guarded.pending_alarm_changes()
    assert guarded.picture.objects == () and (alarm.closed_at_ms, alarm.close_reason) == (T0 + 14_000, "lost")


def test_a_saved_picture_keeps_its_states_when_later_ones_change(live: LiveState) -> None:
    live.ingest(status(ts=T0))
    for _ in range(5):
        next_step(live)
    at_4_s, at_5_s = live.saved_at(T0 + 4000), live.saved_at(T0 + 5000)
    assert at_4_s is not None and sensor_state(at_4_s, "tower-e").state == "ok"
    assert at_5_s is not None and sensor_state(at_5_s, "tower-e").state == "silent"
