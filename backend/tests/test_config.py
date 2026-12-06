import pytest

from app.config import Settings


def test_the_decided_values_are_the_defaults() -> None:
    s = Settings()
    assert (s.correlation_gate_airborne_m, s.correlation_gate_ground_m, s.fusion_fresh_s) == (150.0, 50.0, 3.0)
    assert s.untrusted_clock_sensors == frozenset({"rf-2"})
    assert (s.alarm_open_checks, s.alarm_close_checks) == (3, 5)
    assert s.sensor_silent_s == 5.0


def test_untrusted_sensors_are_set_as_a_json_list(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_UNTRUSTED_CLOCK_SENSORS", '["rf-1", "rf-2"]')
    assert Settings().untrusted_clock_sensors == frozenset({"rf-1", "rf-2"})
    monkeypatch.setenv("APP_UNTRUSTED_CLOCK_SENSORS", "[]")  # every clock trusted
    assert Settings().untrusted_clock_sensors == frozenset()


def test_the_silence_limit_is_a_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_SENSOR_SILENT_S", "8")
    assert Settings().sensor_silent_s == 8.0
