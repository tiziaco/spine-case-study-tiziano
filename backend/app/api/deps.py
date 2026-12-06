from typing import Annotated

from fastapi import Depends, Request

from app.db.session import DbSession
from app.pipeline.live import LiveState
from app.runtime.broadcaster import Broadcaster
from app.schemas.site import SiteOut


def get_broadcaster(request: Request) -> Broadcaster:
    return request.app.state.broadcaster


def get_site(request: Request) -> SiteOut:
    return request.app.state.site


def get_live(request: Request) -> LiveState:
    return request.app.state.live


def get_changed_alarms(request: Request) -> set[str]:
    return request.app.state.changed_alarms


BroadcasterDep = Annotated[Broadcaster, Depends(get_broadcaster)]
ChangedAlarms = Annotated[set[str], Depends(get_changed_alarms)]
Live = Annotated[LiveState, Depends(get_live)]  # read only: only the ingest task changes it
SiteDep = Annotated[SiteOut, Depends(get_site)]

__all__ = ["BroadcasterDep", "ChangedAlarms", "DbSession", "Live", "SiteDep"]
