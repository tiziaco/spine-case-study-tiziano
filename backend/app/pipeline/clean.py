"""Stages 3–5: validate and repair one message, then drop re-deliveries and superseded revisions.

Row-level rules from data-notes §A, in the order they must run:

- #2 `ts` in float seconds (rf-2 after its reboot) → integer ms.
- #3 no valid position → dropped. Runs before dedup, so a broken first copy never hides a valid second one.
  Nor a stated accuracy (`pos_sigma_m`, or the tower's range and bearing sigmas): a position with no stated
  error cannot be weighted against the other sensors'.
- #4 `lat`/`lon` swapped → swapped back when that puts the point on site (repair, don't drop).
- #5 duplicate `msg_id` → keep the first *valid* copy.
- #6 higher `rev` for the same (sensor, track, ts) supersedes the lower one.

Every rule counts what it did in `Counters`. Nothing here raises on bad data.
"""

import math
from collections import OrderedDict
from dataclasses import dataclass
from typing import Literal, TypeGuard, get_args

type EpochMs = int
type LatLon = tuple[float, float]

# A plain alias, not `type`: get_args() reads the values, and Pydantic validates the API schemas with it.
ObjectClass = Literal["drone", "person", "vehicle", "bird", "unknown"]
OBJECT_CLASSES: frozenset[str] = frozenset(get_args(ObjectClass))

# Epoch ms passed 1e11 in 1973; epoch seconds will not reach it for another ~3,000 years.
_SECONDS_BELOW = 1e11

# A position further than this from the site centre is not on site. Sensors see up to ~1.2 km from towers
# that stand within ~1 km of the centre; a swapped frame lands ~4,000 km away (#4). Any value in between works.
SITE_RADIUS_M = 10_000

EARTH_RADIUS_M = 6_371_000

# How long dedup and revision keys are kept, in picture time. Re-deliveries arrive a median 2.7 s after the
# first copy (#5). A copy arriving later than this is applied again, and the track store ignores it as late.
KEY_TTL_MS = 5 * 60_000


@dataclass(slots=True)
class Counters:
    """Data-quality counters. Cumulative for the process; served by /api/health."""

    lines: int = 0  # non-blank lines received
    unparseable: int = 0  # #1 not a JSON object with a known type
    statuses: int = 0  # valid heartbeats: they move the clock and carry the sensor's state
    detections: int = 0  # detections that parsed, before validation
    invalid: int = 0  # #3 dropped: missing or malformed field (no position, bad ts, unknown class)
    off_site: int = 0  # dropped: position not on site, either way round
    ts_seconds: int = 0  # #2 ts converted from seconds to ms (detections and heartbeats)
    swapped: int = 0  # #4 lat/lon swapped back
    duplicates: int = 0  # #5 msg_id already seen
    superseded: int = 0  # #6 (sensor, track, ts) seen again: a lower or equal rev dropped, or replaced by a higher
    out_of_order: int = 0  # #9 older than the track's latest position, or than the track timeout: not applied
    future_ts: int = 0  # ts more than MAX_AHEAD_MS ahead of the picture clock (pipeline/live.py): dropped
    no_clock: int = 0  # detections before the clock started (pipeline/live.py, clock_quorum): skipped
    unknown_sensor: int = 0  # lines naming a sensor sensors.json does not have: no state kept (pipeline/health.py)
    expired: int = 0  # #13 tracks dropped after being silent too long
    alarm_changes_rejected: int = 0  # alarm changes the database refused for good: dropped (runtime/ticker.py)


@dataclass(frozen=True, slots=True)
class Detection:
    sensor: str
    msg_id: str
    track_id: str
    ts: EpochMs
    lat: float
    lon: float
    object_class: ObjectClass
    rev: int
    # The stated accuracy as one error ellipse, the same for both sensor kinds: one axis along the line of sight
    # (`bearing_deg`, degrees from true north), one across it. A tower is surer of its bearing than of its range
    # (in the recording ~2 m across against ~10 m along); RF gives a circle.
    bearing_deg: float
    sigma_along_m: float
    sigma_across_m: float


@dataclass(frozen=True, slots=True)
class Status:
    sensor: str
    ts: EpochMs
    state: str


def normalise_ts(value: object) -> tuple[EpochMs, bool] | None:
    """(ts in integer ms, whether it was converted from seconds), or None if it is not a usable time (#2)."""
    if not _is_number(value) or value <= 0:
        return None
    if value < _SECONDS_BELOW:
        return round(value * 1000), True
    return round(value), False


def distance_m(a: LatLon, b: LatLon) -> float:
    """Approximate ground distance (equirectangular). Fine for "is this on site", not for geometry."""
    (lat1, lon1), (lat2, lon2) = a, b
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return EARTH_RADIUS_M * math.hypot(x, y)


class Cleaner:
    """Owns the dedup and revision keys. Counts into the `Counters` it is given."""

    def __init__(self, site_centre: LatLon, counters: Counters) -> None:
        self._centre = site_centre
        self._counters = counters
        self._msg_ids = _RecentKeys[str, None]()
        self._revisions = _RecentKeys[tuple[str, str, EpochMs], int]()  # (sensor, track, ts) → highest rev

    def clear(self) -> None:
        self._msg_ids.clear()
        self._revisions.clear()

    # Stage 3: validate, normalise, repair.

    def detection(self, raw: dict) -> Detection | None:
        self._counters.detections += 1
        sensor, msg_id, track_id = raw.get("sensor"), raw.get("msg_id"), raw.get("track_id")
        object_class, rev = raw.get("class"), raw.get("rev", 0)  # RF detections carry no rev
        ts = normalise_ts(raw.get("ts"))
        if not (
            _is_text(sensor)
            and _is_text(msg_id)
            and _is_text(track_id)
            and is_object_class(object_class)
            and isinstance(rev, int)
            and not isinstance(rev, bool)
            and ts is not None
        ):
            self._counters.invalid += 1
            return None
        ellipse = _error_ellipse(raw)
        if ellipse is None:
            self._counters.invalid += 1
            return None
        position = self._position(raw.get("lat"), raw.get("lon"))
        if position is None:
            return None
        lat, lon = position
        ts_ms, converted = ts
        self._counters.ts_seconds += converted  # counted once the row is kept: a repair actually applied
        return Detection(sensor, msg_id, track_id, ts_ms, lat, lon, object_class, rev, *ellipse)

    def status(self, raw: dict) -> Status | None:
        sensor, state, ts = raw.get("sensor"), raw.get("state"), normalise_ts(raw.get("ts"))
        if not (_is_text(sensor) and _is_text(state) and ts is not None):
            self._counters.invalid += 1
            return None
        ts_ms, converted = ts
        self._counters.statuses += 1
        self._counters.ts_seconds += converted
        return Status(sensor, ts_ms, state)

    def _position(self, lat: object, lon: object) -> LatLon | None:
        if not (_is_number(lat) and _is_number(lon) and abs(lat) <= 90 and abs(lon) <= 180):
            self._counters.invalid += 1  # #3: missing or NaN
            return None
        if distance_m(self._centre, (lat, lon)) <= SITE_RADIUS_M:
            return float(lat), float(lon)
        if abs(lon) <= 90 and distance_m(self._centre, (lon, lat)) <= SITE_RADIUS_M:
            self._counters.swapped += 1  # #4
            return float(lon), float(lat)
        self._counters.off_site += 1
        return None

    # Stages 4 and 5: drop what the picture already has. `now_ms` is the picture clock, for the key TTL.

    def is_first_valid_copy(self, d: Detection, now_ms: EpochMs) -> bool:
        """#5. Only valid detections get here, so the copy kept is the first *valid* one."""
        if self._msg_ids.contains(d.msg_id, now_ms):
            self._counters.duplicates += 1
            return False
        self._msg_ids.put(d.msg_id, None, now_ms)
        return True

    def is_latest_revision(self, d: Detection, now_ms: EpochMs) -> bool:
        """#6. A higher rev is applied (the track store replaces the position if it is still the latest);
        a lower or equal one arriving after it is dropped. Either way one revision lost: count it once."""
        key = (d.sensor, d.track_id, d.ts)
        previous = self._revisions.get(key, now_ms)
        if previous is not None:
            self._counters.superseded += 1
            if d.rev <= previous:
                return False
        self._revisions.put(key, d.rev, now_ms)
        return True


class _RecentKeys[K, V]:
    """A dict that forgets keys KEY_TTL_MS of picture time after they were first put. Keeps memory bounded.

    Keys are inserted as the picture clock moves forward, so the oldest is always first: expiring is a pop
    from the front, not a scan.
    """

    def __init__(self) -> None:
        self._items: OrderedDict[K, tuple[EpochMs, V]] = OrderedDict()  # key → (first put at, value)

    def get(self, key: K, now_ms: EpochMs) -> V | None:
        self._expire(now_ms)
        item = self._items.get(key)
        return None if item is None else item[1]

    def contains(self, key: K, now_ms: EpochMs) -> bool:
        self._expire(now_ms)
        return key in self._items

    def put(self, key: K, value: V, now_ms: EpochMs) -> None:
        previous = self._items.get(key)
        self._items[key] = (previous[0] if previous else now_ms, value)  # an update keeps its place in line

    def clear(self) -> None:
        self._items.clear()

    def _expire(self, now_ms: EpochMs) -> None:
        cutoff = now_ms - KEY_TTL_MS
        while self._items and next(iter(self._items.values()))[0] < cutoff:
            self._items.popitem(last=False)


def _error_ellipse(raw: dict) -> tuple[float, float, float] | None:
    """(bearing_deg, sigma_along_m, sigma_across_m), or None if the stated accuracy is missing or unusable."""
    if "pos_sigma_m" in raw:  # RF: a circle, which has no direction
        sigma = raw["pos_sigma_m"]
        return (0.0, float(sigma), float(sigma)) if _is_positive(sigma) else None
    bearing, range_m = raw.get("bearing_deg"), raw.get("range_m")
    range_sigma, bearing_sigma = raw.get("range_sigma_m"), raw.get("bearing_sigma_deg")
    if not _is_number(bearing) or not all(_is_positive(v) for v in (range_m, range_sigma, bearing_sigma)):
        return None
    # Across the line of sight, a bearing error of σ radians is σ × range metres.
    return float(bearing), float(range_sigma), range_m * math.radians(bearing_sigma)


def is_object_class(value: object) -> TypeGuard[ObjectClass]:
    return isinstance(value, str) and value in OBJECT_CLASSES


def _is_text(value: object) -> TypeGuard[str]:
    return isinstance(value, str) and value != ""


def _is_number(value: object) -> TypeGuard[int | float]:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _is_positive(value: object) -> TypeGuard[int | float]:
    return _is_number(value) and value > 0
