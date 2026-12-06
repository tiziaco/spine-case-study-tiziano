from fastapi import APIRouter, BackgroundTasks

from app.api.deps import ChangedAlarms, DbSession, Live
from app.schemas.alarm import AckRequest, AlarmOut
from app.services.alarms import alarm_service

router = APIRouter()


@router.get("/alarms")
async def list_alarms(session: DbSession, live: Live) -> list[AlarmOut]:
    """The alarms the operator still has to see. A client reads it on connect, then follows `alarm` events."""
    return [AlarmOut.model_validate(a) for a in await alarm_service.list_current(session, live.now_ms)]


@router.post("/alarms/{alarm_id}/ack")
async def acknowledge(
    alarm_id: str, body: AckRequest, session: DbSession, live: Live, changed: ChangedAlarms, background: BackgroundTasks
) -> AlarmOut:
    """Does not publish: the id goes to the ticker after the commit (a background task runs after the session
    dependency has committed), and the ticker sends the row it reads back to every client on its next tick."""
    alarm = await alarm_service.acknowledge(session, alarm_id, body.operator, live.now_ms)
    background.add_task(changed.add, alarm.id)
    return AlarmOut.model_validate(alarm)
