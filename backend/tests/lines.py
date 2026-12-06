"""Hand-written feed lines for pipeline tests."""

import json

T0 = 1_792_889_400_000  # the recording's first heartbeat, epoch ms
SITE_CENTRE = (48.3110, 11.9185)  # near restricted-core
ON_SITE = (48.3105, 11.9180)  # (lat, lon)
TIMEOUT_MS = 10_000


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
    return json.dumps({**message, "class": cls, **extra})


def status(sensor: str = "tower-n", ts: float = T0, state: str = "ok") -> str:
    return json.dumps({"type": "status", "sensor": sensor, "ts": ts, "state": state})
