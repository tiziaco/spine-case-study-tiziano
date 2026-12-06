from collections.abc import Collection
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import Alarm
from app.pipeline.alarms import AlarmChange
from app.schemas.alarm import AckCreate
from app.services.alarms.exceptions import AlarmNotFoundError
from app.services.alarms.repository import alarm_repository


class AlarmService:
    @staticmethod
    async def apply_change(session: AsyncSession, change: AlarmChange) -> None:
        """An upsert: a change is the alarm's whole state, so the first one inserts the row and every later one
        overwrites it. An alarm that opened and closed between two ticks arrives once, already closed."""
        await alarm_repository.upsert(session, change)

    @staticmethod
    async def get_many(session: AsyncSession, ids: Collection[str]) -> list[Alarm]:
        return await alarm_repository.get_many(session, ids)

    @staticmethod
    async def list_current(session: AsyncSession, now_ms: int | None) -> list[Alarm]:
        """Every alarm except the closed and acknowledged ones whose close is more than the history window behind
        the picture clock. With no clock (before the feed's first line) that age is unknown: every closed and
        acknowledged alarm is left out, every unacknowledged one stays."""
        closed_since_ms = None if now_ms is None else now_ms - get_settings().history_window_s * 1000
        return await alarm_repository.list_current(session, closed_since_ms)

    @staticmethod
    async def acknowledge(session: AsyncSession, alarm_id: str, operator: str, now_ms: int | None) -> Alarm:
        """The first ack wins: a second one gets the existing ack back. Stamped with the picture clock; with no
        clock, with the alarm's own last time (closed, or last seen if still open), so it stays on the timeline."""
        alarm = await alarm_repository.get_by_id(session, alarm_id)
        if not alarm:
            raise AlarmNotFoundError(f"Alarm {alarm_id} not found", alarm_id=alarm_id)
        if alarm.ack is None:
            if now_ms is None:
                now_ms = alarm.closed_at_ms if alarm.closed_at_ms is not None else alarm.last_seen_at_ms
            ack = AckCreate(alarm_id=alarm_id, operator=operator, acked_at=datetime.now(UTC), acked_at_ms=now_ms)
            await alarm_repository.insert_ack_if_absent(session, ack)
            await session.refresh(alarm, attribute_names=["ack"])
        return alarm

    @staticmethod
    async def interrupt_open(session: AsyncSession) -> int:
        """At process start the pipeline is empty, so the alarms left open by the last run are only in SQLite:
        they close here as `interrupted` at their last seen time (never before opened), acks kept. Returns how many."""
        return await alarm_repository.close_open(session)


alarm_service = AlarmService()
