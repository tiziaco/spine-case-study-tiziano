"""The ticker on a hand-built state: persist the pending changes, publish the alarms read back, then the picture."""

import asyncio
import json
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.exc import OperationalError
from starlette.datastructures import State

from app.db.session import transaction
from app.runtime.broadcaster import Broadcaster
from app.runtime.ticker import tick
from app.services.alarms import alarm_service
from tests.lines import SENSORS, T0, YARD, detection, live_state, open_alarm, status


@pytest.fixture
def state(session_factory) -> State:
    return State(
        {
            "live": live_state(zones=YARD),
            "session_factory": session_factory,
            "broadcaster": Broadcaster(),
            "changed_alarms": set(),
        }
    )


def events(queue: asyncio.Queue) -> list[tuple[str, dict]]:
    """Every message published so far, as (event name, payload)."""
    out = []
    while not queue.empty():
        event, data = queue.get_nowait().strip().split("\n")
        out.append((event.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out


async def test_a_tick_stores_the_change_then_publishes_the_alarm_and_the_picture(state: State) -> None:
    queue = state.broadcaster.subscribe()
    open_alarm(state.live)
    await tick(state)
    [(first, alarm), (second, picture)] = events(queue)
    assert (first, second) == ("alarm", "tracks")
    assert (alarm["id"], alarm["opened_at_ms"], alarm["closed_at_ms"], alarm["ack"]) == (
        "test-a1",
        T0 + 1000,
        None,
        None,
    )
    assert picture["at_ms"] == T0 + 3000
    assert state.live.pending_alarm_changes() == [] and state.changed_alarms == set()


async def test_a_tick_with_nothing_pending_publishes_only_the_picture(state: State) -> None:
    queue = state.broadcaster.subscribe()
    await tick(state)
    assert [name for name, _ in events(queue)] == ["tracks"]


async def test_an_ack_reaches_every_subscriber_on_the_next_tick(state: State) -> None:
    open_alarm(state.live)
    await tick(state)
    async with transaction(state.session_factory) as session:
        await alarm_service.acknowledge(session, "test-a1", "Tiziano", T0 + 3000)
    state.changed_alarms.add("test-a1")  # what the ack route's background task does
    queue = state.broadcaster.subscribe()
    await tick(state)
    [(_, alarm), _] = events(queue)
    assert alarm["ack"]["operator"] == "Tiziano"


async def test_a_later_change_is_published_with_the_ack_the_pipeline_knows_nothing_about(state: State) -> None:
    open_alarm(state.live)
    await tick(state)
    async with transaction(state.session_factory) as session:
        await alarm_service.acknowledge(session, "test-a1", "Tiziano", T0 + 3000)
    state.live.ingest(detection("n-4", ts=T0 + 4000))
    queue = state.broadcaster.subscribe()
    await tick(state)
    alarm = dict(events(queue))["alarm"]
    assert (alarm["last_seen_at_ms"], alarm["ack"]["operator"]) == (T0 + 3000, "Tiziano")


async def test_an_alarm_that_opened_and_closed_between_two_ticks_is_published_once_closed(state: State) -> None:
    open_alarm(state.live)
    for s in range(4, 10):  # walks out: outside from the step at 5 s, the fifth check outside is at 9 s
        state.live.ingest(detection(f"n-{s}", ts=T0 + s * 1000, lat=48.3150))
    queue = state.broadcaster.subscribe()
    await tick(state)
    [alarm] = [data for name, data in events(queue) if name == "alarm"]
    assert (alarm["closed_at_ms"], alarm["close_reason"]) == (T0 + 5000, "left")


async def test_a_locked_database_keeps_the_change_for_the_next_tick(state: State, monkeypatch) -> None:
    open_alarm(state.live)
    queue = state.broadcaster.subscribe()
    with monkeypatch.context() as patched:
        patched.setattr(
            alarm_service, "apply_change", AsyncMock(side_effect=OperationalError("", {}, Exception("locked")))
        )
        await tick(state)
    assert [name for name, _ in events(queue)] == ["tracks"] and len(state.live.pending_alarm_changes()) == 1
    await tick(state)
    assert [name for name, _ in events(queue)] == ["alarm", "tracks"]


async def test_a_change_the_database_refuses_for_good_is_dropped_and_counted(state: State, monkeypatch) -> None:
    open_alarm(state.live)
    monkeypatch.setattr(alarm_service, "apply_change", AsyncMock(side_effect=ValueError("bad row")))
    queue = state.broadcaster.subscribe()
    await tick(state)
    assert [name for name, _ in events(queue)] == ["tracks"]
    assert state.live.pending_alarm_changes() == [] and state.live.counters.alarm_changes_rejected == 1


async def test_alarms_that_could_not_be_read_back_are_published_on_a_later_tick(state: State, monkeypatch) -> None:
    open_alarm(state.live)
    queue = state.broadcaster.subscribe()
    with monkeypatch.context() as patched:
        patched.setattr(alarm_service, "get_many", AsyncMock(side_effect=OperationalError("", {}, Exception("locked"))))
        await tick(state)
    # The picture still goes out: a database problem must not look like a stale sensor feed.
    assert [name for name, _ in events(queue)] == ["tracks"] and state.changed_alarms == {"test-a1"}
    await tick(state)
    assert [name for name, _ in events(queue)] == ["alarm", "tracks"]


async def test_an_ack_added_through_a_reference_taken_before_a_tick_is_still_published(state: State) -> None:
    open_alarm(state.live)
    changed = state.changed_alarms  # what the ack route's dependency holds from the start of the request
    await tick(state)  # a tick runs while the route awaits its commit
    async with transaction(state.session_factory) as session:
        await alarm_service.acknowledge(session, "test-a1", "Tiziano", T0 + 3000)
    changed.add("test-a1")  # the route's background task, after the commit
    queue = state.broadcaster.subscribe()
    await tick(state)
    [(_, alarm), _] = events(queue)
    assert alarm["ack"]["operator"] == "Tiziano"


async def test_the_tracks_event_carries_the_oldest_save_and_the_sensors(state: State) -> None:
    queue = state.broadcaster.subscribe()
    state.live.ingest(status(ts=T0))
    state.live.ingest(status(ts=T0 + 1000))
    await tick(state)
    sensors = [{"sensor": s, "state": "ok", "since_ms": T0} for s in SENSORS]
    assert events(queue) == [("tracks", {"at_ms": T0 + 1000, "oldest_at_ms": T0, "objects": [], "sensors": sensors})]
