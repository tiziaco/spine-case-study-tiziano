from dataclasses import asdict

from fastapi import APIRouter

from app.api.deps import BroadcasterDep, Live
from app.schemas.health import HealthOut, PipelineCountersOut, StreamOut

router = APIRouter()


@router.get("/health")
async def health(broadcaster: BroadcasterDep, live: Live) -> HealthOut:
    return HealthOut(
        status="ok",
        sse_clients=broadcaster.client_count,
        stream=StreamOut(connected=live.connected, connections=live.connections),
        picture_at_ms=live.now_ms,
        counters=PipelineCountersOut(**asdict(live.counters)),
    )
