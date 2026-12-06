from typing import Annotated

from fastapi import Depends, Request

from app.db.session import DbSession
from app.runtime.broadcaster import Broadcaster


def get_broadcaster(request: Request) -> Broadcaster:
    return request.app.state.broadcaster


def get_changed_alarms(request: Request) -> set[str]:
    return request.app.state.changed_alarms


BroadcasterDep = Annotated[Broadcaster, Depends(get_broadcaster)]
ChangedAlarms = Annotated[set[str], Depends(get_changed_alarms)]

# Live (LiveState) is added with the pipeline.

__all__ = ["BroadcasterDep", "ChangedAlarms", "DbSession"]
