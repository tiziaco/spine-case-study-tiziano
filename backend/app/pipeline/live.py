"""LiveState: the in-memory picture, and the one place the pipeline stages are wired together.

Only the ingest task changes it, through synchronous methods: a method never yields to the event loop, so
readers (the ticker, HTTP handlers) never see a half-applied message, and no locks are needed.

"Now" is the picture clock, `now_ms`: the latest sensor time processed. Never the wall clock, so a sped-up
replay and the tests behave the same as a live feed.
"""

from dataclasses import dataclass

from app.pipeline.clean import Cleaner, Counters, EpochMs, LatLon, ObjectClass
from app.pipeline.parse import parse_line
from app.pipeline.tracks import TrackStore

# How often silent tracks are swept, in picture time. `TrackStore.update` also checks on every detection.
_EXPIRE_EVERY_MS = 1_000

# A ts further ahead of the picture clock than this is a broken sensor clock, not a gap in the feed: a feed
# silent for longer than the 10 s read timeout (runtime/ingest.py) reconnects, and that resets the clock. Normal
# skew is ~2 s (rf-2, #2). Dropped and counted, so one bad ts can never carry the clock away.
MAX_AHEAD_MS = 60_000


@dataclass(frozen=True, slots=True)
class LiveObject:
    """One object in the picture. For now each sensor track is an object; correlating the tracks that see the
    same physical object will replace how these are built, not their shape."""

    id: str
    object_class: ObjectClass
    lat: float
    lon: float
    sensors: tuple[str, ...]  # contributing sensors
    last_seen_ms: EpochMs


class LiveState:
    def __init__(self, site_centre: LatLon, track_timeout_ms: EpochMs) -> None:
        self.counters = Counters()  # cumulative: survive stream reconnects
        self.connected = False  # the sensor feed, as last reported by the ingest task
        self.connections = 0
        self.now_ms: EpochMs | None = None  # picture clock; None until the first message
        self._cleaner = Cleaner(site_centre, self.counters)
        self._tracks = TrackStore(track_timeout_ms, self.counters)
        self._expired_at_ms: EpochMs = 0
        self._reset_pending = False

    # Mutations: the ingest task only.

    def ingest(self, line: str) -> None:
        """Process one feed line. Never raises on bad data: counts, repairs or skips."""
        if not line.strip():
            return
        if self._reset_pending:
            self._reset()
        self.counters.lines += 1
        raw = parse_line(line)
        if raw is None:
            self.counters.unparseable += 1
            return
        if raw["type"] == "status":
            status = self._cleaner.status(raw)
            if status is not None and not self._too_far_ahead(status.ts):
                self._advance(status.ts)  # heartbeats keep the clock moving, so silent tracks still expire
            return

        detection = self._cleaner.detection(raw)
        if detection is None or self._too_far_ahead(detection.ts):
            return
        now_ms = self._advance(detection.ts)
        if not self._cleaner.is_first_valid_copy(detection, now_ms):
            return
        if not self._cleaner.is_latest_revision(detection, now_ms):
            return
        self._tracks.update(detection, now_ms)

    def stream_connected(self) -> None:
        """A new connection starts a fresh picture, from its first line. What was sent while away is gone (the
        feed is live), the tracks it would have updated are stale, and the source may have restarted on another
        clock: a restarted replay server starts its recording over, and every message would look late or
        duplicate. Until a line arrives the last picture stays: the replay server accepts connections after the
        recording ends and closes them without data, and each retry must not wipe the map."""
        self.connected = True
        self.connections += 1
        self._reset_pending = True

    def stream_disconnected(self) -> None:
        self.connected = False

    def _reset(self) -> None:
        self._reset_pending = False
        self.now_ms = None
        self._expired_at_ms = 0
        self._cleaner.clear()
        self._tracks.clear()

    def _too_far_ahead(self, ts: EpochMs) -> bool:
        # The first message of a connection sets the clock unchecked: there is nothing to compare it with.
        if self.now_ms is not None and ts - self.now_ms > MAX_AHEAD_MS:
            self.counters.future_ts += 1
            return True
        return False

    def _advance(self, ts: EpochMs) -> EpochMs:
        if self.now_ms is None or ts > self.now_ms:
            self.now_ms = ts
        if self.now_ms - self._expired_at_ms >= _EXPIRE_EVERY_MS:
            self._tracks.expire(self.now_ms)
            self._expired_at_ms = self.now_ms
        return self.now_ms

    # Reads: anyone.

    def objects(self) -> list[LiveObject]:
        return sorted(
            (LiveObject(t.id, t.object_class, t.lat, t.lon, (t.sensor,), t.ts) for t in self._tracks.tracks()),
            key=lambda o: o.id,
        )
