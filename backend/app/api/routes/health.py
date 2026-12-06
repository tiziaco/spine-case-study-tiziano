from fastapi import APIRouter

from app.api.deps import BroadcasterDep
from app.schemas.health import HealthOut

router = APIRouter()


@router.get("/health")
async def health(broadcaster: BroadcasterDep) -> HealthOut:
    return HealthOut(status="ok", sse_clients=broadcaster.client_count)
