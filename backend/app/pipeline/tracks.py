"""Stage 6: the latest state of each sensor track.

A track is one sensor's view of one object, keyed by (sensor, track_id). Two rules from data-notes §C:

- #9 delivery is out of order: a detection older than the track's latest is not applied, so a late message
  never moves a track backwards. Nor is one older than the timeout: its track has expired, or would have, and
  applying it would bring back an object that is gone. (The 15-minute history, which will need them, is not
  built yet.)
- #13 a sensor reuses a track ID for a different object after a silence. A track silent longer than the
  timeout is gone: dropped by `expire`, and if its ID comes back, it starts a new track with a new `id`.
"""

from collections.abc import Iterable
from dataclasses import dataclass

from app.pipeline.clean import Counters, Detection, EpochMs, ObjectClass


@dataclass(slots=True)
class Track:
    id: str  # unique for the life of the process, even when the sensor reuses its track ID (#13)
    sensor: str
    track_id: str
    object_class: ObjectClass
    lat: float
    lon: float
    ts: EpochMs  # sensor time of the latest detection applied
    rev: int


class TrackStore:
    """Counts into the `Counters` it is given: `out_of_order` and `expired`."""

    def __init__(self, timeout_ms: EpochMs, counters: Counters) -> None:
        self._timeout_ms = timeout_ms
        self._counters = counters
        self._tracks: dict[tuple[str, str], Track] = {}

    def tracks(self) -> Iterable[Track]:
        return self._tracks.values()

    def update(self, d: Detection, now_ms: EpochMs) -> None:
        if now_ms - d.ts > self._timeout_ms:
            self._counters.out_of_order += 1
            return
        key = (d.sensor, d.track_id)
        track = self._tracks.get(key)
        # Checked here as well as in `expire`, which only runs ~1 Hz: a reused ID must never extend the old track.
        expired = track is not None and d.ts - track.ts > self._timeout_ms
        if track is None or expired:
            self._counters.expired += expired
            self._tracks[key] = Track(_track_id(d), d.sensor, d.track_id, d.object_class, d.lat, d.lon, d.ts, d.rev)
            return
        if (d.ts, d.rev) <= (track.ts, track.rev):  # same ts with a higher rev is a correction (#6): applied
            self._counters.out_of_order += 1
            return
        track.object_class, track.lat, track.lon, track.ts, track.rev = d.object_class, d.lat, d.lon, d.ts, d.rev

    def expire(self, now_ms: EpochMs) -> None:
        """Drop tracks silent for longer than the timeout."""
        silent = [key for key, track in self._tracks.items() if now_ms - track.ts > self._timeout_ms]
        for key in silent:
            del self._tracks[key]
        self._counters.expired += len(silent)

    def clear(self) -> None:
        self._tracks.clear()


def _track_id(d: Detection) -> str:
    # The sensor's track ID plus the time this track started: a reused ID (#13) gets a different id.
    return f"{d.sensor}:{d.track_id}:{d.ts}"
