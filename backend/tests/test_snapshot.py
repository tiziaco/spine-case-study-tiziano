import re

import httpx
import pytest

from app.main import app
from tests.lines import SENSORS, T0, detection, status

EMPTY = {"at_ms": None, "oldest_at_ms": None, "objects": [], "sensors": []}
OK_SINCE_T0 = [{"sensor": sensor, "state": "ok", "since_ms": T0} for sensor in SENSORS]


async def test_snapshot_is_empty_before_any_data(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/snapshot")
    assert response.status_code == 200
    assert response.json() == EMPTY


async def test_snapshot_returns_the_live_picture(client: httpx.AsyncClient) -> None:
    live = app.state.live  # ingest is disabled in tests: feed it directly
    live.ingest(detection("s-1", sensor="tower-s", track_id="S-0001", ts=T0, lat=48.3101, lon=11.9181, cls="drone"))
    live.ingest(status(ts=T0 + 1000))  # the object shows from the next step, one second of picture clock later

    response = await client.get("/api/snapshot")
    assert response.status_code == 200
    body = response.json()
    assert re.fullmatch(r"[0-9a-f]{8}-1", body["objects"][0].pop("id"))  # a random run token, then a counter
    assert body == {
        "at_ms": T0 + 1000,
        "oldest_at_ms": T0,
        "objects": [
            {
                "object_class": "drone",
                "lat": 48.3101,
                "lon": 11.9181,
                "sensors": ["tower-s"],
                "fresh_sensors": ["tower-s"],
                "last_seen_ms": T0,
            }
        ],
        "sensors": OK_SINCE_T0,
    }


async def test_at_returns_the_saved_picture_at_or_before_it(client: httpx.AsyncClient) -> None:
    live = app.state.live
    live.ingest(status(ts=T0))
    live.ingest(detection("n-1", ts=T0 + 200))
    live.ingest(status(ts=T0 + 5000))  # saves at 0 s (empty) and 5 s (one object), none in between

    async def at(ms: int) -> dict:
        response = await client.get("/api/snapshot", params={"at": ms})
        assert response.status_code == 200
        return response.json()

    assert await at(T0) == {"at_ms": T0, "oldest_at_ms": T0, "objects": [], "sensors": OK_SINCE_T0}
    assert (await at(T0 + 4999))["at_ms"] == T0  # between two saves: the earlier one
    at_5_s = await at(T0 + 5000)
    assert (at_5_s["at_ms"], len(at_5_s["objects"])) == (T0 + 5000, 1)
    assert (await at(32_503_680_000_000))["at_ms"] == T0 + 5000  # the year 3000: the newest save
    for too_early in (T0 - 1, -1):  # before the left end, which the browser may know a tick late: the oldest save
        assert await at(too_early) == {"at_ms": T0, "oldest_at_ms": T0, "objects": [], "sensors": OK_SINCE_T0}


async def test_at_with_nothing_saved_is_the_empty_picture(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/snapshot", params={"at": T0})
    assert (response.status_code, response.json()) == (200, EMPTY)


@pytest.mark.parametrize("at", ["abc", "1.5"])
async def test_a_non_integer_at_is_422(client: httpx.AsyncClient, at: str) -> None:
    assert (await client.get("/api/snapshot", params={"at": at})).status_code == 422
