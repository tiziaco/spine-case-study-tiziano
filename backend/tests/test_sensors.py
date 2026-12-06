"""SensorMonitor: hand-written calls, no feed lines. (test_health.py is the /api/health route test.)"""

import pytest

from app.pipeline.clean import Counters
from app.pipeline.health import SensorHealth, SensorMonitor
from tests.lines import T0

IDS = ("tower-n", "rf-2")


@pytest.fixture
def counters() -> Counters:
    return Counters()


@pytest.fixture
def monitor(counters: Counters) -> SensorMonitor:
    return SensorMonitor(IDS, 5000, counters)


def test_no_states_before_the_start_then_every_sensor_is_ok(monitor: SensorMonitor) -> None:
    assert monitor.states() == () and monitor.check(T0) == []
    monitor.start(T0 + 300)
    assert monitor.states() == (SensorHealth("tower-n", "ok", T0), SensorHealth("rf-2", "ok", T0))  # whole second
    assert monitor.check(T0) == []  # a start is not a change
    assert monitor.check(T0 + 5000) == []  # silence counts from the start itself: 4.7 s
    assert monitor.check(T0 + 6000)[0] == SensorHealth("tower-n", "silent", T0 + 300)


def test_silent_at_exactly_the_limit_since_the_last_message(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.heard("tower-n", T0 + 1000)
    monitor.heard("rf-2", T0 + 1001)
    assert monitor.check(T0 + 6000) == [SensorHealth("tower-n", "silent", T0 + 1000)]  # 5,000 ms; rf-2 is at 4,999
    assert monitor.states()[1] == SensorHealth("rf-2", "ok", T0)


def test_a_sensor_never_heard_is_silent_since_the_start(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.heard("tower-n", T0 + 4000)
    assert monitor.check(T0 + 4000) == []
    assert monitor.check(T0 + 5000) == [SensorHealth("rf-2", "silent", T0)]


def test_a_report_shows_on_the_next_check_since_that_check(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.reported("rf-2", "booting")
    assert monitor.states()[1].state == "ok"  # nothing changes between checks
    assert monitor.check(T0 + 1000) == [SensorHealth("rf-2", "booting", T0 + 1000)]
    assert monitor.check(T0 + 2000) == []
    monitor.reported("rf-2", "ok")
    assert monitor.check(T0 + 3000) == [SensorHealth("rf-2", "ok", T0 + 3000)]


def test_a_silent_sensor_heard_again_takes_its_last_report(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    assert len(monitor.check(T0 + 5000)) == 2  # both silent
    monitor.reported("rf-2", "booting")
    monitor.heard("rf-2", T0 + 5200)
    monitor.heard("tower-n", T0 + 5300)
    assert monitor.check(T0 + 6000) == [
        SensorHealth("tower-n", "ok", T0 + 6000),
        SensorHealth("rf-2", "booting", T0 + 6000),
    ]


def test_an_unknown_name_gets_no_state_and_is_counted(monitor: SensorMonitor, counters: Counters) -> None:
    monitor.start(T0)
    monitor.heard("tower-x", T0)
    monitor.reported("tower-x", "booting")
    assert counters.unknown_sensor == 1
    assert [h.sensor for h in monitor.states()] == list(IDS) and monitor.check(T0 + 1000) == []


@pytest.mark.parametrize("sensor", [None, 7, "", ["tower-n"], {"id": "tower-n"}])
def test_a_sensor_field_that_is_not_text_is_ignored(monitor: SensorMonitor, counters: Counters, sensor: object) -> None:
    monitor.start(T0)
    monitor.heard(sensor, T0 + 4000)  # must not raise: a list or a dict cannot be a dict key
    assert counters.unknown_sensor == 0
    assert len(monitor.check(T0 + 5000)) == 2  # nothing was stamped: both silent


def test_another_state_word_changes_nothing(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.reported("rf-2", "booting")
    monitor.reported("rf-2", "degraded")
    assert monitor.check(T0 + 1000) == [SensorHealth("rf-2", "booting", T0 + 1000)]


def test_a_report_before_the_start_shows_on_the_first_check(monitor: SensorMonitor) -> None:
    monitor.reported("rf-2", "booting")
    monitor.heard("rf-2", None)  # no clock yet: nothing to stamp
    assert monitor.states() == ()
    monitor.start(T0 + 300)
    assert monitor.check(T0) == [SensorHealth("rf-2", "booting", T0)]


def test_clear_then_start_is_all_ok_again_and_reports_who_was_not(monitor: SensorMonitor) -> None:
    assert monitor.start(T0) == []  # the first start: nothing to compare with
    monitor.reported("rf-2", "booting")
    monitor.heard("rf-2", T0 + 1000)
    assert [h.state for h in monitor.check(T0 + 5000)] == ["silent", "booting"]
    monitor.clear()
    assert monitor.states() == () and monitor.check(T0 + 6000) == []  # nothing to check until the clock starts
    ok = [SensorHealth("tower-n", "ok", T0 + 60_000), SensorHealth("rf-2", "ok", T0 + 60_000)]
    assert monitor.start(T0 + 60_000) == ok  # a change for each: the log follows the pictures
    assert monitor.check(T0 + 60_000) == [] and list(monitor.states()) == ok


def test_a_start_reports_only_the_sensors_that_were_not_ok(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.heard("rf-2", T0 + 1000)
    monitor.check(T0 + 5000)  # tower-n silent, rf-2 ok
    monitor.clear()
    assert monitor.start(T0 + 60_000) == [SensorHealth("tower-n", "ok", T0 + 60_000)]


def test_a_site_with_no_sensors_has_no_states(counters: Counters) -> None:
    empty = SensorMonitor((), 5000, counters)
    empty.start(T0)
    empty.heard("tower-n", T0)
    assert empty.check(T0 + 5000) == [] and empty.states() == () and counters.unknown_sensor == 1


def test_two_clears_before_a_start_still_report_who_was_not_ok(monitor: SensorMonitor) -> None:
    monitor.start(T0)
    monitor.heard("rf-2", T0 + 1000)
    monitor.check(T0 + 5000)  # tower-n silent
    monitor.clear()
    monitor.clear()  # a second reconnect before the clock started again
    assert monitor.start(T0 + 60_000) == [SensorHealth("tower-n", "ok", T0 + 60_000)]
    monitor.clear()
    assert monitor.start(T0 + 120_000) == []  # reported once: the next start compares with the ok states
