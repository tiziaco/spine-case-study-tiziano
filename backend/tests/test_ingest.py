"""The ingest task's log lines, and how log lines are printed. The stream loop needs a server: not tested here."""

import logging

import pytest

from app.logs import ExtraFormatter
from app.runtime.ingest import log_sensor_changes
from tests.lines import T0, live_state, status


def test_each_sensor_change_is_logged_once(caplog: pytest.LogCaptureFixture) -> None:
    live = live_state(sensors=("tower-n", "tower-e"))
    live.ingest(status(ts=T0))
    live.ingest(status(sensor="tower-e", ts=T0 + 200, state="booting"))
    for ts in (T0 + 1000, T0 + 3000, T0 + 6000):  # booting from 1 s; silent at 6 s, 5.8 s after its heartbeat
        live.ingest(status(ts=ts))
    live.ingest(status(sensor="tower-e", ts=T0 + 6100, state="ok"))
    live.ingest(status(ts=T0 + 7000))
    with caplog.at_level(logging.INFO, logger="app.runtime.ingest"):
        log_sensor_changes(live)
        log_sensor_changes(live)  # nothing left to log
    assert [(r.levelname, r.getMessage(), r.sensor, r.since_ms) for r in caplog.records] == [
        ("INFO", "sensor_booting", "tower-e", T0 + 1000),
        ("WARNING", "sensor_silent", "tower-e", T0 + 200),
        ("INFO", "sensor_ok", "tower-e", T0 + 7000),
    ]


def test_the_log_output_shows_the_extra_fields() -> None:
    record = logging.makeLogRecord(
        {
            "name": "app.runtime.ingest",
            "levelname": "WARNING",
            "msg": "sensor_silent",
            "sensor": "tower-e",
            "since_ms": T0,
        }
    )
    assert ExtraFormatter(logging.BASIC_FORMAT).format(record) == (
        f"WARNING:app.runtime.ingest:sensor_silent sensor='tower-e' since_ms={T0}"
    )


def test_a_record_without_extra_fields_is_unchanged() -> None:
    record = logging.makeLogRecord({"name": "app.runtime.ingest", "levelname": "WARNING", "msg": "stream_ended"})
    assert ExtraFormatter(logging.BASIC_FORMAT).format(record) == "WARNING:app.runtime.ingest:stream_ended"


def test_a_value_from_a_request_cannot_start_a_log_line_of_its_own() -> None:
    forged = "x\nINFO:app.runtime.ingest:sensor_ok"  # an alarm id from the URL, %0A decoded
    record = logging.makeLogRecord(
        {"name": "app.x", "levelname": "WARNING", "msg": "service_error", "alarm_id": forged}
    )
    text = ExtraFormatter(logging.BASIC_FORMAT).format(record)
    assert "\n" not in text
    assert text == "WARNING:app.x:service_error alarm_id='x\\nINFO:app.runtime.ingest:sensor_ok'"
