"""Stage 7: group the sensor tracks that see the same physical thing into one object, and fuse its position.

Each real intrusion is seen by 3–6 sensors, each with its own track ID. Two rules (DECISIONS.md, "How detections
from several sensors become one object"):

- Match once, when a track starts. It joins the nearest live object of its class that has no track from its
  sensor yet, within the gate (150 m for drone and bird, 50 m for the rest); otherwise it starts a new object.
  It stays with that object until it ends. One track per sensor is what keeps two people 2.5 m apart as two.
- Fuse the fresh tracks. The position is the tracks updated in the last 3 s, each weighted by its stated error
  ellipse. With none fresh, the object keeps its last fused position until its last track ends.

An object is the set of live tracks that share an `object_id`. No member list is kept here: a track that expires
or is replaced (#13) just stops appearing, and an object with no tracks left stops appearing with it.

An object's class is the class of the track that created it, and it never changes. Membership is decided once,
so a track that a sensor later calls something else stays, and the object does not follow it: an `unknown` that
becomes a `person` stays `unknown`. The recording has no class change (DECISIONS.md, "What I did not verify").
"""

import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.pipeline.clean import EARTH_RADIUS_M, EpochMs, LatLon, ObjectClass, distance_m
from app.pipeline.tracks import Track

AIRBORNE: frozenset[ObjectClass] = frozenset({"drone", "bird"})  # the wide gate; the rest get the narrow one


@dataclass(frozen=True, slots=True)
class LiveObject:
    """One physical thing in the picture: the sensor tracks that see it, fused into one position."""

    id: str
    object_class: ObjectClass
    lat: float
    lon: float
    sensors: tuple[str, ...]  # every sensor with a live track on it, sorted
    last_seen_ms: EpochMs  # picture-clock time of its latest detection
    fresh_sensors: tuple[str, ...]  # the sensors with a track on it updated in the last 3 s, sorted

    @property
    def fresh(self) -> bool:
        """The position was fused this step (a track updated in the last 3 s), not held."""
        return bool(self.fresh_sensors)


@dataclass(slots=True)
class _Known:
    """What the correlator itself remembers about an object; everything else is read from its tracks."""

    object_class: ObjectClass  # from the track that created it, fixed
    position: LatLon  # the last fused position: held while no track is fresh


class Correlator:
    def __init__(
        self,
        site_centre: LatLon,
        *,
        gate_airborne_m: float,
        gate_ground_m: float,
        fresh_ms: EpochMs,
        id_token: str,
    ) -> None:
        self._centre = site_centre
        self._gate_airborne_m = gate_airborne_m
        self._gate_ground_m = gate_ground_m
        self._fresh_ms = fresh_ms
        # Ids are `<token>-<n>`. The token is made once per process, so ids never repeat across restarts; the
        # counter is never reset, so they never repeat within one either.
        self._id_token = id_token
        self._count = 0
        self._known: dict[str, _Known] = {}  # by object id, in creation order

    def assign(self, track: Track, tracks: Iterable[Track], now_ms: EpochMs) -> None:
        """Decide, once, which object a new track belongs to. `tracks` is every live track, the new one included."""
        gate = self._gate_airborne_m if track.object_class in AIRBORNE else self._gate_ground_m
        nearest: tuple[float, str] | None = None
        for object_id, members in self._grouped(tracks).items():  # oldest first: an exact tie goes to the older
            known = self._known[object_id]
            if known.object_class != track.object_class or any(t.sensor == track.sensor for t in members):
                continue
            d = distance_m((track.lat, track.lon), self._position(members, known, now_ms))
            if d <= gate and (nearest is None or d < nearest[0]):
                nearest = (d, object_id)
        if nearest is not None:
            track.object_id = nearest[1]
            return
        self._count += 1
        track.object_id = f"{self._id_token}-{self._count}"
        self._known[track.object_id] = _Known(track.object_class, (track.lat, track.lon))

    def objects(self, tracks: Iterable[Track], at_ms: EpochMs) -> tuple[LiveObject, ...]:
        """The objects at `at_ms`, in creation order. Remembers each fused position; forgets the ended objects."""
        grouped = self._grouped(tracks)
        self._known = {object_id: self._known[object_id] for object_id in grouped}
        result = []
        for object_id, members in grouped.items():
            known = self._known[object_id]
            known.position = self._position(members, known, at_ms)
            sensors = tuple(sorted({t.sensor for t in members}))
            last_seen_ms = max(t.seen_ms for t in members)
            fresh_sensors = tuple(sorted({t.sensor for t in members if at_ms - t.seen_ms <= self._fresh_ms}))
            result.append(
                LiveObject(object_id, known.object_class, *known.position, sensors, last_seen_ms, fresh_sensors)
            )
        return tuple(result)

    def clear(self) -> None:
        """Forget every object (a feed reconnect). The id counter goes on."""
        self._known.clear()

    def _grouped(self, tracks: Iterable[Track]) -> dict[str, list[Track]]:
        """Live tracks by object id, in the objects' creation order. A track not assigned yet is left out."""
        members: defaultdict[str, list[Track]] = defaultdict(list)
        for t in tracks:
            members[t.object_id].append(t)
        return {object_id: members[object_id] for object_id in self._known if object_id in members}

    def _position(self, members: list[Track], known: _Known, at_ms: EpochMs) -> LatLon:
        fresh = [t for t in members if at_ms - t.seen_ms <= self._fresh_ms]
        return fuse(fresh, self._centre) if fresh else known.position


def fuse(tracks: Sequence[Track], centre: LatLon) -> LatLon:
    """The tracks' positions, each weighted by its error ellipse: W = u uᵀ/σ_along² + v vᵀ/σ_across², with u
    along the line of sight and v across it. The result is (Σ W)⁻¹ Σ W p, with the 2x2 inverse written out.

    Worked in metres east and north of the site centre (equirectangular, as `distance_m`). Not UTM: tower bearings
    are from true north, and UTM's grid north is about 2° off it here, which would rotate every ellipse.
    """
    if len(tracks) == 1:
        return tracks[0].lat, tracks[0].lon
    lat0, lon0 = centre
    metres_per_deg_lat = EARTH_RADIUS_M * math.pi / 180
    metres_per_deg_lon = metres_per_deg_lat * math.cos(math.radians(lat0))
    A = H = C = sx = sy = 0.0  # Σ W = [[A, H], [H, C]] (symmetric), and Σ W p = (sx, sy)
    for t in tracks:
        x, y = (t.lon - lon0) * metres_per_deg_lon, (t.lat - lat0) * metres_per_deg_lat
        b = math.radians(t.bearing_deg)
        ux, uy = math.sin(b), math.cos(b)  # along the line of sight
        vx, vy = math.cos(b), -math.sin(b)  # across it
        wa, wc = 1 / t.sigma_along_m**2, 1 / t.sigma_across_m**2
        a, h, c = wa * ux * ux + wc * vx * vx, wa * ux * uy + wc * vx * vy, wa * uy * uy + wc * vy * vy
        A, H, C = A + a, H + h, C + c
        sx, sy = sx + a * x + h * y, sy + h * x + c * y
    det = A * C - H * H  # > 0: every sigma is positive (clean.py), so each W is positive definite
    x, y = (C * sx - H * sy) / det, (A * sy - H * sx) / det
    return lat0 + y / metres_per_deg_lat, lon0 + x / metres_per_deg_lon
