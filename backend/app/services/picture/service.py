"""The picture as the API shows it, built from LiveState. No repository: nothing here touches the DB.

Shared by GET /api/snapshot and the ticker's `tracks` event, so the two can never disagree on the shape.
"""

from app.pipeline.live import LiveState
from app.schemas.picture import PictureObjectOut, PictureOut


class PictureService:
    @staticmethod
    def live(live: LiveState) -> PictureOut:
        return PictureOut(
            at_ms=live.now_ms,
            objects=[PictureObjectOut.model_validate(o, from_attributes=True) for o in live.objects()],
        )


picture_service = PictureService()
