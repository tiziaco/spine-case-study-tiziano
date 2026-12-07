"""The picture as the API shows it, built from LiveState. No repository: nothing here touches the DB.

The live picture is shared by GET /api/snapshot and the ticker's `tracks` event, and the saved picture at T by
GET /api/snapshot?at=. All three go through one builder, so they can never disagree on the shape.
"""

from app.pipeline.live import LiveState, Picture
from app.schemas.picture import PictureObjectOut, PictureOut, SensorHealthOut


class PictureService:
    @staticmethod
    def live(live: LiveState) -> PictureOut:
        return _out(live, live.picture)  # the last step's picture: built by the pipeline, never here

    @staticmethod
    def at(live: LiveState, at_ms: int) -> PictureOut:
        """The saved picture at or before `at_ms`, with its own time. None saved: the empty picture.
        Before the oldest save: the oldest, as the future gives the newest. The browser learns the left end from the
        last `tracks` event, up to a tick late, so a replay or a drag to the left end may ask for a dropped second."""
        oldest = live.oldest_at_ms
        return _out(live, live.saved_at(at_ms if oldest is None else max(at_ms, oldest)) or Picture(None, ()))


def _out(live: LiveState, picture: Picture) -> PictureOut:
    return PictureOut(
        at_ms=picture.at_ms,
        oldest_at_ms=live.oldest_at_ms,
        objects=[PictureObjectOut.model_validate(o, from_attributes=True) for o in picture.objects],
        sensors=[SensorHealthOut.model_validate(s, from_attributes=True) for s in picture.sensors],
    )


picture_service = PictureService()
