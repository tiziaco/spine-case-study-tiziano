"""Every table is imported here, so `Base.metadata.create_all` sees them all."""

from app.models.alarm import Ack, Alarm
from app.models.base import Base

__all__ = ["Ack", "Alarm", "Base"]
