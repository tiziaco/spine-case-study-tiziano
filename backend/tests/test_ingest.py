"""The ingest task's log lines. The stream loop itself needs a server and is not tested here."""

import logging

import pytest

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
