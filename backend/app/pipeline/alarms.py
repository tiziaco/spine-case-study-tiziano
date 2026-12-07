"""Stage 9: turn the objects of each 1 s picture into alarms. One alarm is one object, one zone, one stay.

- Checked once per step, only in the zones that list the object's class, and only on a fresh (fused) position.
- Opens after 3 consecutive checks inside; the opened time is the first of them. A check counts only when the
  object has a detection newer than the last one counted: a position stays fresh for 3 s, so one detection alone
  would pass 3 checks. A fresh check with nothing new neither counts nor restarts the count.
- Closes as `left` after 5 consecutive checks outside, at the first; a return before the fifth keeps it open.
- Closes as `lost` when the object ends inside, or as `left` when it ends during the count outside.
- `interrupt()` closes every open alarm at its last seen time (a fresh picture). DECISIONS.md has the reasons.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from typing import Literal

from app.pipeline.clean import EpochMs, ObjectClass
from app.pipeline.correlate import LiveObject
from app.pipeline.zones import Zone, zones_at

CloseReason = Literal["left", "lost", "interrupted"]


@dataclass(frozen=True, slots=True)
class AlarmChange:
    """The full state of one alarm after a change: what the alarm row should now hold."""

    alarm_id: str
    zone_id: str
    object_id: str
    object_class: ObjectClass
    opened_at_ms: EpochMs
    last_seen_at_ms: EpochMs
    closed_at_ms: EpochMs | None
    close_reason: CloseReason | None
    sensors: tuple[str, ...]  # every sensor on the object during the stay, sorted
    lat: float
    lon: float


@dataclass(slots=True)
class _Run:
    """Consecutive checks inside that have not opened an alarm yet."""

    first_ms: EpochMs
    count: int = 0
    seen_ms: EpochMs = -1  # the object's last detection at the last check counted
    sensors: set[str] = field(default_factory=set)


@dataclass(slots=True)
class _Open:
    """An open alarm: its state, and the consecutive checks outside so far."""

    alarm: AlarmChange
    outside: int = 0
    outside_since_ms: EpochMs = 0  # the first check outside; read only while `outside > 0`


type _Key = tuple[str, str]  # (object id, zone id)


class AlarmRules:
    def __init__(self, zones: Sequence[Zone], *, open_checks: int, close_checks: int, id_token: str) -> None:
        self._zones = zones
        self._open_checks = open_checks
        self._close_checks = close_checks
        # Ids are `<token>-a<n>`, like object ids: the token is per process, the counter is never reset.
        self._id_token = id_token
        self._count = 0
        self._runs: dict[_Key, _Run] = {}
        self._open: dict[_Key, _Open] = {}

    def step(self, objects: Iterable[LiveObject], at_ms: EpochMs) -> list[AlarmChange]:
        """One check of every object at `at_ms`. Returns the alarms that opened, moved or closed."""
        changes: list[AlarmChange] = []
        runs: dict[_Key, _Run] = {}  # only the runs this step continues survive it
        present: set[str] = set()
        for obj in objects:
            present.add(obj.id)
            watching = [z for z in self._zones if obj.object_class in z.alarm_classes]
            if not obj.fresh or not watching:
                continue  # a held position is no check: it breaks a run toward opening, and pauses a count outside
            inside = {z.id for z in zones_at(watching, obj.lat, obj.lon)}
            for zone in watching:
                key = (obj.id, zone.id)
                if key in self._open:
                    change = self._check_open(self._open[key], zone.id in inside, obj, at_ms)
                    if change is not None:
                        changes.append(change)
                elif zone.id in inside:
                    run = runs[key] = self._runs.get(key) or _Run(at_ms)
                    run.sensors.update(obj.sensors)
                    if obj.last_seen_ms <= run.seen_ms:
                        continue  # the same detection as the last check counted: the run goes on, uncounted
                    run.count += 1
                    run.seen_ms = obj.last_seen_ms
                    if run.count == self._open_checks:
                        del runs[key]
                        changes.append(self._raise(key, run, obj))
        self._runs = runs
        for key, state in list(self._open.items()):
            if key[0] not in present:  # the object ended
                if state.outside > 0:
                    changes.append(self._close(key, state.outside_since_ms, "left"))
                else:
                    changes.append(self._close(key, at_ms, "lost"))
        return changes

    def interrupt(self) -> list[AlarmChange]:
        """Close every open alarm at its last seen time and forget the runs. The id counter goes on.

        Last seen can be before the opened time (a check sees a detection up to 3 s old), so never close before
        the open."""
        changes = [
            self._close(key, max(state.alarm.last_seen_at_ms, state.alarm.opened_at_ms), "interrupted")
            for key, state in list(self._open.items())
        ]
        self._runs.clear()
        return changes

    def _check_open(self, state: _Open, inside: bool, obj: LiveObject, at_ms: EpochMs) -> AlarmChange | None:
        key = (obj.id, state.alarm.zone_id)
        if inside:
            state.outside = 0
            sensors = tuple(sorted({*state.alarm.sensors, *obj.sensors}))
            state.alarm = replace(
                state.alarm, last_seen_at_ms=obj.last_seen_ms, sensors=sensors, lat=obj.lat, lon=obj.lon
            )
            return state.alarm
        if state.outside == 0:
            state.outside_since_ms = at_ms
        state.outside += 1
        if state.outside == self._close_checks:
            return self._close(key, state.outside_since_ms, "left")
        return None

    def _raise(self, key: _Key, run: _Run, obj: LiveObject) -> AlarmChange:
        self._count += 1
        alarm = AlarmChange(
            alarm_id=f"{self._id_token}-a{self._count}",
            zone_id=key[1],
            object_id=obj.id,
            object_class=obj.object_class,
            opened_at_ms=run.first_ms,
            last_seen_at_ms=obj.last_seen_ms,
            closed_at_ms=None,
            close_reason=None,
            sensors=tuple(sorted(run.sensors)),
            lat=obj.lat,
            lon=obj.lon,
        )
        self._open[key] = _Open(alarm)
        return alarm

    def _close(self, key: _Key, closed_at_ms: EpochMs, reason: CloseReason) -> AlarmChange:
        return replace(self._open.pop(key).alarm, closed_at_ms=closed_at_ms, close_reason=reason)
