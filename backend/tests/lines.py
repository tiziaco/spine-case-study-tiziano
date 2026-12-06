"""Hand-written feed lines, zones and alarm changes for tests."""

import json

from app.pipeline.alarms import AlarmChange
from app.pipeline.clean import Cleaner, Counters, Detection
from app.pipeline.correlate import LiveObject
from app.pipeline.health import SensorHealth
from app.pipeline.live import LiveState, Picture
from app.pipeline.zones import build_zones

T0 = 1_792_889_400_000  # the recording's first heartbeat, epoch ms
SITE_CENTRE = (48.3110, 11.9185)  # near restricted-core
ON_SITE = (48.3105, 11.9180)  # (lat, lon)
TIMEOUT_MS = 10_000
SENSORS = ("tower-n", "tower-e", "tower-s", "tower-w", "rf-1", "rf-2")  # sensors.json order

# The alarm table as `main` made it, before close_reason and sensors
OLD_ALARM_TABLE = """CREATE TABLE alarm (id VARCHAR PRIMARY KEY, zone_id VARCHAR, object_id VARCHAR,
    object_class VARCHAR, opened_at_ms INTEGER, last_seen_at_ms INTEGER, closed_at_ms INTEGER, lat FLOAT, lon FLOAT)"""

# The accuracy fields every tower line in the recording carries. An RF line has `pos_sigma_m` instead.
TOWER_ACCURACY = {"bearing_deg": 0.0, "range_m": 500.0, "range_sigma_m": 5.0, "bearing_sigma_deg": 0.5}


def detection(
    msg_id: str = "n-1",
    *,
    sensor: str = "tower-n",
    track_id: str = "N-0001",
    # `object`: the tests build malformed lines on purpose. lat/lon None leaves the field out.
    ts: object = T0,
    lat: object = ON_SITE[0],
    lon: object = ON_SITE[1],
    cls: str = "person",
    **extra: object,
) -> str:
    message = {"type": "detection", "sensor": sensor, "msg_id": msg_id, "track_id": track_id, "ts": ts}
    if lat is not None:
        message["lat"] = lat
    if lon is not None:
        message["lon"] = lon
    accuracy = {} if "pos_sigma_m" in extra else TOWER_ACCURACY
    return json.dumps({**message, "class": cls, **accuracy, **extra})


def status(sensor: str = "tower-n", ts: float = T0, state: str = "ok") -> str:
    return json.dumps({"type": "status", "sensor": sensor, "ts": ts, "state": state})


def zone_feature(zone_id: str, classes: list[str], west: float, south: float, east: float, north: float) -> dict:
    """A square zone as a site.geojson feature, named after its id."""
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]  # lon, lat
    return {
        "type": "Feature",
        "properties": {"id": zone_id, "name": zone_id, "alarm_classes": classes},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


YARD = build_zones({"features": [zone_feature("yard", ["person"], 11.9170, 48.3100, 11.9190, 48.3110)]})  # ON_SITE


def cleaned(line: str) -> Detection:
    """One detection line through a fresh cleaner, which must keep it."""
    d = Cleaner(SITE_CENTRE, Counters()).detection(json.loads(line))
    assert d is not None
    return d


def live_state(**overrides: object) -> LiveState:
    """A LiveState with the decided values; rf-2's clock is not trusted, object ids start with `test-`. One
    exception: one trusted line starts the clock (decided: two), so a test about another rule needs no second
    sensor. test_live.py tests the quorum, and the replay test runs with two."""
    defaults: dict = dict(
        site_centre=SITE_CENTRE,
        track_timeout_ms=TIMEOUT_MS,
        gate_airborne_m=150,
        gate_ground_m=50,
        fusion_fresh_ms=3000,
        untrusted_clock_sensors=frozenset({"rf-2"}),
        id_token="test",
        zones=(),
        alarm_open_checks=3,
        alarm_close_checks=5,
        pictures_kept=900,
        clock_quorum=1,
        sensors=SENSORS,
        sensor_silent_ms=5000,
    )
    return LiveState(**(defaults | overrides))


def all_ok(since_ms: int) -> tuple[SensorHealth, ...]:
    return tuple(SensorHealth(sensor, "ok", since_ms) for sensor in SENSORS)


def sensor_state(picture: Picture, sensor: str) -> SensorHealth:
    [health] = [h for h in picture.sensors if h.sensor == sensor]
    return health


def next_step(live: LiveState) -> tuple[LiveObject, ...]:
    """Move the clock into the next whole second with a heartbeat, which runs one step: the objects it built."""
    assert live.now_ms is not None
    live.ingest(status(ts=live.now_ms - live.now_ms % 1000 + 1000))
    return live.picture.objects


def open_alarm(live: LiveState) -> AlarmChange:
    """One person in YARD for four seconds of feed: the steps at 1, 2 and 3 s open one alarm. Its pending change."""
    for s in range(4):
        live.ingest(detection(f"n-{s}", ts=T0 + s * 1000))
    [change] = live.pending_alarm_changes()
    return change


def alarm_change(**overrides: object) -> AlarmChange:
    """An open alarm on a person in the yard, as the pipeline would queue it."""
    defaults: dict = dict(
        alarm_id="test-a1",
        zone_id="yard",
        object_id="test-1",
        object_class="person",
        opened_at_ms=T0 + 1000,
        last_seen_at_ms=T0 + 2000,
        closed_at_ms=None,
        close_reason=None,
        sensors=("tower-n",),
        lat=ON_SITE[0],
        lon=ON_SITE[1],
    )
    return AlarmChange(**(defaults | overrides))
