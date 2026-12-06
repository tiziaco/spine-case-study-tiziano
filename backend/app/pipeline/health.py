"""Sensor health: the state each sensor is in, on the picture clock.

A sensor is silent when no line of any kind from it has arrived for the limit (5 s), measured on the picture clock
by arrival, never by the sensor's own timestamps. Otherwise it is in the state of its last valid heartbeat, `ok` or
`booting`. `since_ms` is its last message for `silent`, and the second of the step that first showed the state for
`ok` and `booting`. A clock start (process start, feed reconnect) makes every sensor `ok` and heard at that moment:
a change for a sensor a feed reconnect found silent or booting, so the log follows the pictures.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.pipeline.clean import Counters, EpochMs

SensorState = Literal["ok", "booting", "silent"]


@dataclass(frozen=True, slots=True)
class SensorHealth:
    sensor: str
    state: SensorState
    since_ms: EpochMs  # picture clock: when the sensor entered this state


class SensorMonitor:
    """What each configured sensor last reported and when it was last heard, on the picture clock."""

    def __init__(self, sensors: Sequence[str], silent_after_ms: EpochMs, counters: Counters) -> None:
        self._ids = tuple(sensors)  # sensors.json order: the order of the states in a picture
        self._silent_after_ms = silent_after_ms
        self._counters = counters
        self._reported: dict[str, SensorState] = dict.fromkeys(self._ids, "ok")  # the last valid heartbeat's state
        self._heard_ms: dict[str, EpochMs] = {}  # the picture clock at its last line; empty until start()
        self._states: dict[str, SensorHealth] = {}  # what the pictures show; empty until start()
        self._previous: dict[str, SensorHealth] = {}  # the states a clear() set aside, for the next start()

    def clear(self) -> None:
        """A fresh picture: no times, no states, every reported state back to ok. The states are set aside for the
        next start() to compare with. A second clear before that start keeps the first one's: they are what the log
        last said."""
        self._reported = dict.fromkeys(self._ids, "ok")
        self._heard_ms.clear()
        if self._states:
            self._previous, self._states = self._states, {}

    def start(self, now_ms: EpochMs) -> list[SensorHealth]:
        """The clock started: every sensor is heard now, and ok since the whole second of the first step, which shows
        it. Returns the sensors that were not ok before (after a feed reconnect), in sensors.json order, like check().
        At process start: none."""
        since_ms = now_ms - now_ms % 1000
        changes = []
        for sensor in self._ids:
            self._heard_ms[sensor] = now_ms  # silence is measured from the start itself
            self._states[sensor] = SensorHealth(sensor, "ok", since_ms)
            previous = self._previous.get(sensor)
            if previous is not None and previous.state != "ok":
                changes.append(self._states[sensor])
        self._previous = {}
        return changes

    def heard(self, sensor: object, now_ms: EpochMs | None) -> None:
        """Any parsed line. Not text: ignored. Not configured: counted. Before the clock: not stamped."""
        if not isinstance(sensor, str) or not sensor:  # first: a list or a dict cannot be looked up in a dict
            return
        if sensor not in self._reported:
            self._counters.unknown_sensor += 1
            return
        if now_ms is not None:
            self._heard_ms[sensor] = now_ms

    def reported(self, sensor: str, state: str) -> None:
        """A valid heartbeat. A state other than ok or booting, or an unknown sensor, changes nothing."""
        if sensor in self._reported and state in ("ok", "booting"):
            self._reported[sensor] = state

    def check(self, at_ms: EpochMs) -> list[SensorHealth]:
        """The step, at its whole second. Returns the sensors whose state changed, in sensors.json order."""
        changes = []
        for sensor, previous in self._states.items():
            heard_ms = self._heard_ms[sensor]
            state = "silent" if at_ms - heard_ms >= self._silent_after_ms else self._reported[sensor]
            if state != previous.state:
                since_ms = heard_ms if state == "silent" else at_ms
                self._states[sensor] = SensorHealth(sensor, state, since_ms)
                changes.append(self._states[sensor])
        return changes

    def states(self) -> tuple[SensorHealth, ...]:
        """One per configured sensor, in sensors.json order. Empty before start()."""
        return tuple(self._states.values())
