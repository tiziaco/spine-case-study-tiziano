from datetime import datetime

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Alarm(Base):
    __tablename__ = "alarm"

    id: Mapped[str] = mapped_column(primary_key=True)
    zone_id: Mapped[str]
    object_id: Mapped[str]
    object_class: Mapped[str]
    opened_at_ms: Mapped[int]  # sensor time (epoch ms)
    last_seen_at_ms: Mapped[int]
    closed_at_ms: Mapped[int | None]
    lat: Mapped[float]
    lon: Mapped[float]
    ack: Mapped["Ack | None"] = relationship(lazy="joined")  # always loaded with the alarm


class Ack(Base):
    __tablename__ = "ack"

    alarm_id: Mapped[str] = mapped_column(ForeignKey("alarm.id"), primary_key=True)  # one ack per alarm
    operator: Mapped[str]
    acked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # wall clock UTC: the audit record
    acked_at_ms: Mapped[int]  # picture clock: places the ack on the timeline
