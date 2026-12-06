"""The alarms service on a real in-memory database. Every call runs in its own transaction, as the ticker's do."""

from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.session import transaction
from app.models import Alarm
from app.pipeline.alarms import AlarmChange
from app.schemas.alarm import AlarmOut
from app.services.alarms import AlarmNotFoundError, alarm_service
from tests.lines import T0, alarm_change

type Factory = async_sessionmaker[AsyncSession]


async def apply(factory: Factory, change: AlarmChange) -> None:
    async with transaction(factory) as session:
        await alarm_service.apply_change(session, change)


async def ack(
    factory: Factory, alarm_id: str = "test-a1", operator: str = "Tiziano", now_ms: int | None = T0 + 9000
) -> Alarm:
    async with transaction(factory) as session:
        return await alarm_service.acknowledge(session, alarm_id, operator, now_ms)


async def listed(factory: Factory, now_ms: int | None) -> list[str]:
    async with transaction(factory) as session:
        return [a.id for a in await alarm_service.list_current(session, now_ms)]


async def stored(factory: Factory, alarm_id: str = "test-a1") -> Alarm:
    async with transaction(factory) as session:
        [alarm] = await alarm_service.get_many(session, [alarm_id])
        return alarm


NOW = T0 + 2_000_000
WINDOW = 900_000  # history_window_s, in ms


async def test_a_change_inserts_the_alarm_and_a_later_one_updates_it(session_factory) -> None:
    await apply(session_factory, alarm_change())
    await apply(session_factory, alarm_change(last_seen_at_ms=T0 + 5000, sensors=("rf-1", "tower-n"), lat=48.3106))
    row = await stored(session_factory)
    assert (row.opened_at_ms, row.last_seen_at_ms, row.sensors, row.lat) == (
        T0 + 1000,
        T0 + 5000,
        ["rf-1", "tower-n"],
        48.3106,
    )
    assert (row.closed_at_ms, row.close_reason, row.ack) == (None, None, None)


async def test_an_alarm_first_seen_already_closed_is_stored_closed(session_factory) -> None:
    await apply(session_factory, alarm_change(closed_at_ms=T0 + 5000, close_reason="left"))
    row = await stored(session_factory)
    assert (row.closed_at_ms, row.close_reason) == (T0 + 5000, "left")


async def test_a_change_after_the_ack_keeps_the_ack(session_factory) -> None:
    await apply(session_factory, alarm_change())
    await ack(session_factory)
    await apply(session_factory, alarm_change(closed_at_ms=T0 + 20_000, close_reason="lost"))
    row = await stored(session_factory)
    assert (row.close_reason, row.ack.operator) == ("lost", "Tiziano")


async def test_the_list_drops_closed_and_acknowledged_alarms_after_15_minutes(session_factory) -> None:
    def closed(alarm_id: str, n: int, closed_at_ms: int) -> AlarmChange:
        return alarm_change(alarm_id=alarm_id, opened_at_ms=T0 + n, closed_at_ms=closed_at_ms, close_reason="left")

    await apply(session_factory, alarm_change(alarm_id="open", opened_at_ms=T0 + 1))
    await apply(session_factory, closed("old-unacked", 2, NOW - 3 * WINDOW))
    await apply(session_factory, closed("edge", 3, NOW - WINDOW))
    await apply(session_factory, closed("gone", 4, NOW - WINDOW - 1))
    await apply(session_factory, alarm_change(alarm_id="open-acked", opened_at_ms=T0 + 5))
    for alarm_id in ("edge", "gone", "open-acked"):
        await ack(session_factory, alarm_id)

    assert await listed(session_factory, NOW) == ["open", "old-unacked", "edge", "open-acked"]  # by opened time
    assert await listed(session_factory, None) == [
        "open",
        "old-unacked",
        "open-acked",
    ]  # no clock: none of the acked closed


async def test_the_first_ack_wins(session_factory) -> None:
    await apply(session_factory, alarm_change())
    first = await ack(session_factory, operator="Tiziano", now_ms=T0 + 9000)
    second = await ack(session_factory, operator="Someone else", now_ms=T0 + 20_000)
    assert (first.ack.operator, first.ack.acked_at_ms) == ("Tiziano", T0 + 9000)
    assert (second.ack.operator, second.ack.acked_at_ms) == ("Tiziano", T0 + 9000)


async def test_a_closed_alarm_is_acknowledged_and_stays_closed(session_factory) -> None:
    await apply(session_factory, alarm_change(closed_at_ms=T0 + 5000, close_reason="left"))
    acked = await ack(session_factory)
    assert (acked.ack.operator, acked.closed_at_ms, acked.close_reason) == ("Tiziano", T0 + 5000, "left")


async def test_with_no_clock_an_ack_takes_the_alarms_closed_time(session_factory) -> None:
    await apply(session_factory, alarm_change(alarm_id="closed", closed_at_ms=T0 + 5000, close_reason="interrupted"))
    await apply(session_factory, alarm_change(alarm_id="open"))
    assert (await ack(session_factory, "closed", now_ms=None)).ack.acked_at_ms == T0 + 5000
    assert (await ack(session_factory, "open", now_ms=None)).ack.acked_at_ms == T0 + 2000  # its last seen time


async def test_an_unknown_alarm_cannot_be_acknowledged(session_factory) -> None:
    with pytest.raises(AlarmNotFoundError):
        await ack(session_factory, "nope")


async def test_the_ack_time_is_read_back_as_utc(session_factory) -> None:
    await apply(session_factory, alarm_change())
    await ack(session_factory)
    out = AlarmOut.model_validate(await stored(session_factory))
    assert out.ack is not None and out.ack.acked_at.utcoffset() == timedelta(0)


async def test_interrupt_open_closes_every_open_alarm_and_keeps_the_acks(session_factory) -> None:
    await apply(session_factory, alarm_change(alarm_id="a", last_seen_at_ms=T0 + 7000))
    await apply(session_factory, alarm_change(alarm_id="b", last_seen_at_ms=T0 + 8000))
    await apply(session_factory, alarm_change(alarm_id="c", closed_at_ms=T0 + 3000, close_reason="left"))
    await ack(session_factory, "a")
    async with transaction(session_factory) as session:
        assert await alarm_service.interrupt_open(session) == 2
    a = await stored(session_factory, "a")
    b = await stored(session_factory, "b")
    c = await stored(session_factory, "c")
    assert (a.closed_at_ms, a.close_reason, a.ack.operator) == (T0 + 7000, "interrupted", "Tiziano")
    assert (b.closed_at_ms, b.close_reason) == (T0 + 8000, "interrupted")
    assert (c.closed_at_ms, c.close_reason) == (T0 + 3000, "left")


async def test_interrupt_open_never_closes_an_alarm_before_it_opened(session_factory) -> None:
    await apply(session_factory, alarm_change(opened_at_ms=T0 + 3000, last_seen_at_ms=T0 + 1000))
    async with transaction(session_factory) as session:
        await alarm_service.interrupt_open(session)
    assert (await stored(session_factory)).closed_at_ms == T0 + 3000
