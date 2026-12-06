"""Stage 6: the latest state of each sensor track.

A track is one sensor's view of one object, keyed by (sensor, track_id). Two rules from data-notes §C:

- #9 delivery is out of order: a detection older than the track's latest is not applied, so a late message
  never moves a track backwards. Nor is one older than the timeout: its track has expired, or would have, and
  applying it would bring back an object that is gone. (The 15-minute history, which will need them, is not
  built yet.)
- #13 a sensor reuses a track ID for a different object after a silence. A track silent longer than the
  timeout is gone: dropped by `expire`, and if its ID comes back, it starts a new track, which the correlator
  matches afresh (pipeline/correlate.py).

Two times per track. `ts` is the sensor's own time: it orders one sensor's messages against each other (late
messages, `rev`, the reuse check). `seen_ms` is the same moment on the picture clock, `min(ts, now_ms)`: a
sensor whose clock runs ahead (rf-2, #8) is never seen in the picture's future. It drives expiry.
"""

from collections.abc import Iterable
from dataclasses import dataclass

from app.pipeline.clean import Counters, Detection, EpochMs, ObjectClass


@dataclass(slots=True)
class Track:
    sensor: str
    track_id: str
    object_class: ObjectClass
    lat: float
    lon: float
    ts: EpochMs  # sensor time of the latest detection applied
    rev: int
    seen_ms: EpochMs  # picture-clock time of the latest detection applied: min(ts, now_ms)
    bearing_deg: float  # the error ellipse of the latest detection applied (clean.Detection)
    sigma_along_m: float
    sigma_across_m: float
    object_id: str = ""  # set once by the correlator, when the track starts


class TrackStore:
    """Counts into the `Counters` it is given: `out_of_order` and `expired`."""

    def __init__(self, timeout_ms: EpochMs, counters: Counters) -> None:
        self._timeout_ms = timeout_ms
        self._counters = counters
        self._tracks: dict[tuple[str, str], Track] = {}

    def tracks(self) -> Iterable[Track]:
        return self._tracks.values()

    def update(self, d: Detection, now_ms: EpochMs) -> Track | None:
        """Apply a detection. Returns the track if this call started it, so it can be correlated at once."""
        if now_ms - d.ts > self._timeout_ms:
            self._counters.out_of_order += 1
            return None
        key = (d.sensor, d.track_id)
        track = self._tracks.get(key)
        # Checked here as well as in `expire`, which only runs ~1 Hz: a reused ID must never extend the old track.
        expired = track is not None and d.ts - track.ts > self._timeout_ms
        if track is None or expired:
            self._counters.expired += expired
            track = Track(
                d.sensor,
                d.track_id,
                d.object_class,
                d.lat,
                d.lon,
                d.ts,
                d.rev,
                min(d.ts, now_ms),
                d.bearing_deg,
                d.sigma_along_m,
                d.sigma_across_m,
            )
            self._tracks[key] = track
            return track
        if (d.ts, d.rev) <= (track.ts, track.rev):  # same ts with a higher rev is a correction (#6): applied
            self._counters.out_of_order += 1
            return None
        track.object_class, track.lat, track.lon, track.ts, track.rev = d.object_class, d.lat, d.lon, d.ts, d.rev
        track.seen_ms = min(d.ts, now_ms)
        track.bearing_deg, track.sigma_along_m, track.sigma_across_m = d.bearing_deg, d.sigma_along_m, d.sigma_across_m
        return None

    def expire(self, now_ms: EpochMs) -> None:
        """Drop tracks silent, on the picture clock, for longer than the timeout. Called once per picture step with
        the step's whole second (pipeline/live.py), so a track ends at the first step more than the timeout after
        it was last seen: a 10 s timeout keeps it 10–11 s."""
        silent = [key for key, track in self._tracks.items() if now_ms - track.seen_ms > self._timeout_ms]
        for key in silent:
            del self._tracks[key]
        self._counters.expired += len(silent)

    def clear(self) -> None:
        self._tracks.clear()
