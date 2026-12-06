from fastapi import APIRouter

from app.api.deps import SiteDep
from app.schemas.site import SiteOut

router = APIRouter()


@router.get("/site")
async def site(site: SiteDep) -> SiteOut:
    """Zones (buffers already applied), sensors and timezone. Static: built once at startup."""
    return site
