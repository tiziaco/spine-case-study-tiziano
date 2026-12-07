"""The alarm rules on constructed objects: one check per step, one second apart."""

from dataclasses import replace

import pytest

from app.pipeline.alarms import AlarmChange, AlarmRules
from app.pipeline.correlate import LiveObject
from app.pipeline.zones import build_zones
from tests.lines import T0, zone_feature

ZONES = build_zones(
    {
        "features": [
            zone_feature("yard", ["drone", "person"], 11.9100, 48.3100, 11.9120, 48.3120),
            zone_feature("gate", ["person"], 11.9110, 48.3100, 11.9130, 48.3120),  # overlaps yard's east half
        ]
    }
)
IN_YARD = (48.3110, 11.9105)  # (lat, lon), yard only
IN_YARD_2 = (48.3112, 11.9106)
IN_BOTH = (48.3110, 11.9115)
OUTSIDE = (48.3150, 11.9105)


def rules() -> AlarmRules:
    return AlarmRules(ZONES, open_checks=3, close_checks=5, id_token="test")


def at(second: int) -> int:
    return T0 + second * 1000


def thing(position=IN_YARD, *, id="test-1", cls="person", sensors=("tower-n",), fresh=True) -> LiveObject:
    return LiveObject(id, cls, *position, sensors, T0, sensors if fresh else ())  # pyright: ignore[reportArgumentType]


def check(r: AlarmRules, seconds: range, *objects: LiveObject) -> list[AlarmChange]:
    """The same objects checked once a second. A fresh object was last seen at the second of its check."""
    changes = []
    for s in seconds:
        changes += r.step([replace(o, last_seen_ms=at(s)) if o.fresh else o for o in objects], at(s))
    return changes


def test_the_third_check_inside_opens_an_alarm_dated_at_the_first() -> None:
    r = rules()
    assert check(r, range(0, 2), thing()) == []
    [opened] = check(r, range(2, 3), thing())
    assert opened == AlarmChange(
        "test-a1", "yard", "test-1", "person", at(0), at(2), None, None, ("tower-n",), *IN_YARD
    )


def test_a_stay_under_three_checks_raises_nothing() -> None:
    r = rules()
    assert check(r, range(0, 2), thing()) + check(r, range(2, 3), thing(OUTSIDE)) + check(r, range(3, 5), thing()) == []
    [opened] = check(r, range(5, 6), thing())
    assert opened.opened_at_ms == at(3)  # the count started again


def test_one_detection_inside_opens_no_alarm() -> None:
    r = rules()
    one_detection = replace(thing(), last_seen_ms=at(-1))  # its position stays fresh for 3 s: three checks see it
    assert [r.step([one_detection], at(s)) for s in range(0, 3)] == [[], [], []]


def test_a_check_with_no_new_detection_neither_counts_nor_restarts_the_count() -> None:
    r = rules()
    assert check(r, range(0, 2), thing()) == []  # two counted
    assert r.step([replace(thing(), last_seen_ms=at(1))], at(2)) == []  # still fresh, nothing new: not the third
    [opened] = check(r, range(3, 4), thing())
    assert opened.opened_at_ms == at(0)  # the same count went on


def test_two_intruders_in_one_zone_are_two_alarms() -> None:
    changes = check(rules(), range(0, 3), thing(id="test-1"), thing(id="test-2"))
    assert [(c.alarm_id, c.object_id) for c in changes] == [("test-a1", "test-1"), ("test-a2", "test-2")]


def test_one_object_in_two_zones_is_two_alarms() -> None:
    changes = check(rules(), range(0, 3), thing(IN_BOTH))
    assert sorted(c.zone_id for c in changes) == ["gate", "yard"]
    assert len({c.alarm_id for c in changes}) == 2


@pytest.mark.parametrize("cls", ["unknown", "bird", "vehicle"])
def test_a_class_no_zone_lists_never_alarms(cls: str) -> None:
    assert check(rules(), range(0, 10), thing(IN_BOTH, cls=cls)) == []


def test_a_drone_alarms_only_in_the_zone_that_lists_drones() -> None:
    [opened] = check(rules(), range(0, 3), thing(IN_BOTH, cls="drone"))
    assert opened.zone_id == "yard"


def test_an_open_alarm_follows_the_object_while_it_is_inside() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    [update] = check(r, range(3, 4), thing(IN_YARD_2))
    assert (update.alarm_id, update.lat, update.lon) == ("test-a1", *IN_YARD_2)
    assert (update.last_seen_at_ms, update.closed_at_ms) == (at(3), None)


def test_five_checks_outside_close_as_left_at_the_first() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    assert check(r, range(3, 7), thing(OUTSIDE)) == []
    [closed] = check(r, range(7, 8), thing(OUTSIDE))
    assert (closed.closed_at_ms, closed.close_reason) == (at(3), "left")
    assert (closed.lat, closed.lon, closed.last_seen_at_ms) == (*IN_YARD, at(2))  # the last position inside


def test_a_return_within_five_checks_keeps_the_alarm() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    check(r, range(3, 7), thing(OUTSIDE))  # four outside
    [back] = check(r, range(7, 8), thing())
    assert (back.alarm_id, back.closed_at_ms) == ("test-a1", None)
    assert check(r, range(8, 12), thing(OUTSIDE)) == []  # the count of five started again
    [closed] = check(r, range(12, 13), thing(OUTSIDE))
    assert closed.closed_at_ms == at(8)


def test_a_return_after_the_close_is_a_new_alarm() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    check(r, range(3, 8), thing(OUTSIDE))
    changes = check(r, range(8, 11), thing())
    assert [(c.alarm_id, c.opened_at_ms) for c in changes] == [("test-a2", at(8))]


def test_an_object_that_ends_inside_closes_as_lost_at_that_step() -> None:
    r = rules()
    check(r, range(0, 5), thing())
    [closed] = r.step([], at(5))
    assert (closed.closed_at_ms, closed.close_reason, closed.last_seen_at_ms) == (at(5), "lost", at(4))


def test_an_object_that_leaves_and_ends_within_five_checks_closes_as_left() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    check(r, range(3, 5), thing(OUTSIDE))
    [closed] = r.step([], at(5))
    assert (closed.closed_at_ms, closed.close_reason) == (at(3), "left")


def test_the_alarm_lists_every_sensor_that_saw_the_object_during_the_stay() -> None:
    r = rules()
    check(r, range(0, 1), thing(cls="drone", sensors=("tower-e",)))
    check(r, range(1, 2), thing(cls="drone", sensors=("tower-e", "tower-n")))
    [opened] = check(r, range(2, 3), thing(cls="drone", sensors=("tower-n",)))
    assert opened.sensors == ("tower-e", "tower-n")  # a drone with no RF alarms, and lists towers only
    [update] = check(r, range(3, 4), thing(cls="drone", sensors=("tower-w",)))
    assert update.sensors == ("tower-e", "tower-n", "tower-w")


def test_the_only_sensor_going_silent_ends_as_lost() -> None:
    r = rules()
    check(r, range(0, 4), thing())
    held = replace(thing(fresh=False), last_seen_ms=at(3))
    assert check(r, range(4, 14), held) == []  # a held position: nothing changes, the alarm stays open
    [closed] = r.step([], at(14))
    assert (closed.closed_at_ms, closed.close_reason, closed.last_seen_at_ms) == (at(14), "lost", at(3))


def test_a_stale_check_breaks_an_opening_run() -> None:
    r = rules()
    assert (
        check(r, range(0, 2), thing()) + check(r, range(2, 3), thing(fresh=False)) + check(r, range(3, 5), thing())
        == []
    )
    [opened] = check(r, range(5, 6), thing())
    assert opened.opened_at_ms == at(3)


def test_a_stale_check_pauses_a_closing_run() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    check(r, range(3, 5), thing(OUTSIDE))  # two outside
    check(r, range(5, 7), thing(OUTSIDE, fresh=False))  # two stale: not counted, and not cancelling
    assert check(r, range(7, 9), thing(OUTSIDE)) == []  # four outside
    [closed] = check(r, range(9, 10), thing(OUTSIDE))
    assert (closed.closed_at_ms, closed.close_reason) == (at(3), "left")


def test_interrupt_closes_the_open_alarms_at_their_last_seen_time() -> None:
    r = rules()
    check(r, range(0, 3), thing())
    check(r, range(3, 5), thing(), thing(id="test-2"))  # test-2: two checks, not open yet
    [closed] = r.interrupt()
    assert (closed.alarm_id, closed.closed_at_ms, closed.close_reason) == ("test-a1", at(4), "interrupted")
    assert r.interrupt() == []
    changes = check(r, range(5, 8), thing(id="test-2"))
    assert [(c.alarm_id, c.opened_at_ms) for c in changes] == [("test-a2", at(5))]  # run forgotten, counter kept


def test_interrupt_never_closes_an_alarm_before_it_opened() -> None:
    r = rules()
    for s, seen_ms in enumerate((T0 - 900, T0 - 800, T0 - 700)):  # three late detections, each still fresh
        r.step([replace(thing(), last_seen_ms=seen_ms)], at(s))
    [closed] = r.interrupt()
    assert (closed.opened_at_ms, closed.closed_at_ms) == (at(0), at(0))  # not at(-1), its last seen time
