"""All database access for alarms and acks. Private to the alarms service. Never commits: the session owner does."""

from collections.abc import Collection

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Ack, Alarm
from app.pipeline.alarms import AlarmChange
from app.schemas.alarm import AckCreate


class AlarmRepository:
    @staticmethod
    async def get_by_id(session: AsyncSession, alarm_id: str) -> Alarm | None:
        return await session.get(Alarm, alarm_id)

    @staticmethod
    async def get_many(session: AsyncSession, ids: Collection[str]) -> list[Alarm]:
        result = await session.scalars(select(Alarm).where(Alarm.id.in_(ids)).order_by(Alarm.opened_at_ms))
        return list(result)

    @staticmethod
    async def list_current(session: AsyncSession, closed_since_ms: int | None) -> list[Alarm]:
        """Open, or not acknowledged, or closed at or after `closed_since_ms` (left out when None)."""
        keep = [Alarm.closed_at_ms.is_(None), ~Alarm.ack.has()]
        if closed_since_ms is not None:
            keep.append(Alarm.closed_at_ms >= closed_since_ms)
        result = await session.scalars(select(Alarm).where(or_(*keep)).order_by(Alarm.opened_at_ms))
        return list(result)

    @staticmethod
    async def upsert(session: AsyncSession, change: AlarmChange) -> None:
        """Insert the row, or update what can change. The id, zone, object, class and opened time never do."""
        values = dict(
            id=change.alarm_id,
            zone_id=change.zone_id,
            object_id=change.object_id,
            object_class=change.object_class,
            opened_at_ms=change.opened_at_ms,
            last_seen_at_ms=change.last_seen_at_ms,
            closed_at_ms=change.closed_at_ms,
            close_reason=change.close_reason,
            sensors=list(change.sensors),
            lat=change.lat,
            lon=change.lon,
        )
        changing = ("last_seen_at_ms", "closed_at_ms", "close_reason", "sensors", "lat", "lon")
        stmt = sqlite_insert(Alarm).values(**values)
        stmt = stmt.on_conflict_do_update(index_elements=[Alarm.id], set_={k: values[k] for k in changing})
        await session.execute(stmt)

    @staticmethod
    async def insert_ack_if_absent(session: AsyncSession, ack: AckCreate) -> None:
        stmt = sqlite_insert(Ack).values(**ack.model_dump()).on_conflict_do_nothing(index_elements=[Ack.alarm_id])
        await session.execute(stmt)

    @staticmethod
    async def close_open(session: AsyncSession) -> int:
        stmt = (
            update(Alarm)
            .where(Alarm.closed_at_ms.is_(None))
            # SQLite's two-argument max() is the larger of the two: never closed before it opened.
            .values(closed_at_ms=func.max(Alarm.last_seen_at_ms, Alarm.opened_at_ms), close_reason="interrupted")
        )
        result = await session.execute(stmt)
        return result.rowcount


alarm_repository = AlarmRepository()
