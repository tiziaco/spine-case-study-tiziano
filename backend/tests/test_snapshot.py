import re

import httpx

from app.main import app
from tests.lines import T0, detection, status


async def test_snapshot_is_empty_before_any_data(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/snapshot")
    assert response.status_code == 200
    assert response.json() == {"at_ms": None, "objects": []}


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
        "objects": [
            {
                "object_class": "drone",
                "lat": 48.3101,
                "lon": 11.9181,
                "sensors": ["tower-s"],
                "last_seen_ms": T0,
            }
        ],
    }
