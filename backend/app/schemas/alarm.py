from datetime import UTC, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator

from app.pipeline.alarms import CloseReason
from app.schemas.site import ObjectClass


class AckOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    operator: str
    acked_at: datetime  # wall clock, UTC: the audit record
    acked_at_ms: int  # picture clock

    @field_validator("acked_at")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=UTC)  # SQLite returns it naive; it was stored as UTC


class AlarmOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    zone_id: str
    object_id: str
    object_class: ObjectClass
    opened_at_ms: int
    last_seen_at_ms: int
    closed_at_ms: int | None
    close_reason: CloseReason | None
    sensors: list[str]
    lat: float
    lon: float
    ack: AckOut | None


class AckRequest(BaseModel):
    # The name typed into the UI's operator field, trusted as sent: with real auth it would come from the session.
    operator: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class AckCreate(BaseModel):
    alarm_id: str
    operator: str
    acked_at: datetime
    acked_at_ms: int
