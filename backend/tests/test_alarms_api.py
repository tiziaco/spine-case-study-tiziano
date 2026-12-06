"""GET /api/alarms and POST /api/alarms/{id}/ack through the app, each test on its own in-memory database."""

from datetime import datetime, timedelta

import pytest

from app.db.session import transaction
from app.main import app
from app.pipeline.alarms import AlarmChange
from app.services.alarms import alarm_service
from tests.lines import ON_SITE, T0, alarm_change, status


async def seed(change: AlarmChange) -> None:
    async with transaction(app.state.session_factory) as session:
        await alarm_service.apply_change(session, change)


async def test_the_list_is_empty_on_a_new_database(client) -> None:
    assert (await client.get("/api/alarms")).json() == []


async def test_the_list_returns_alarms_in_the_api_shape(client) -> None:
    await seed(alarm_change())
    assert (await client.get("/api/alarms")).json() == [
        {
            "id": "test-a1",
            "zone_id": "yard",
            "object_id": "test-1",
            "object_class": "person",
            "opened_at_ms": T0 + 1000,
            "last_seen_at_ms": T0 + 2000,
            "closed_at_ms": None,
            "close_reason": None,
            "sensors": ["tower-n"],
            "lat": ON_SITE[0],
            "lon": ON_SITE[1],
            "ack": None,
        }
    ]


async def test_an_ack_is_stamped_with_the_picture_clock_and_handed_to_the_ticker(client) -> None:
    await seed(alarm_change())
    app.state.live.ingest(status(ts=T0 + 9500))
    response = await client.post("/api/alarms/test-a1/ack", json={"operator": "  Tiziano  "})
    assert response.status_code == 200
    ack = response.json()["ack"]
    assert (ack["operator"], ack["acked_at_ms"]) == ("Tiziano", T0 + 9500)  # stripped; the clock, not the whole second
    assert datetime.fromisoformat(ack["acked_at"]).utcoffset() == timedelta(0)
    assert app.state.changed_alarms == {"test-a1"}


async def test_a_second_ack_returns_the_first(client) -> None:
    await seed(alarm_change())
    await client.post("/api/alarms/test-a1/ack", json={"operator": "Tiziano"})
    again = await client.post("/api/alarms/test-a1/ack", json={"operator": "Someone else"})
    assert (again.status_code, again.json()["ack"]["operator"]) == (200, "Tiziano")


async def test_a_closed_alarm_can_be_acknowledged_and_then_leaves_the_list_after_15_minutes(client) -> None:
    await seed(alarm_change(closed_at_ms=T0 + 5000, close_reason="left"))
    app.state.live.ingest(status(ts=T0 + 6000))
    assert (await client.post("/api/alarms/test-a1/ack", json={"operator": "Tiziano"})).status_code == 200
    assert len((await client.get("/api/alarms")).json()) == 1
    for s in range(60, 1020, 60):  # the clock accepts jumps of up to 60 s
        app.state.live.ingest(status(ts=T0 + s * 1000))
    assert (await client.get("/api/alarms")).json() == []  # 955 s after it closed


async def test_with_no_clock_an_ack_takes_the_closed_time(client) -> None:
    await seed(alarm_change(closed_at_ms=T0 + 5000, close_reason="interrupted"))
    response = await client.post("/api/alarms/test-a1/ack", json={"operator": "Tiziano"})
    assert response.json()["ack"]["acked_at_ms"] == T0 + 5000


async def test_acknowledging_an_unknown_alarm_is_a_404_with_its_own_code(client) -> None:
    response = await client.post("/api/alarms/nope/ack", json={"operator": "Tiziano"})
    assert (response.status_code, response.json()["error"]) == (404, "ALARM_NOT_FOUND")
    assert app.state.changed_alarms == set()


@pytest.mark.parametrize("operator", ["", "   ", "x" * 81])
async def test_an_ack_needs_an_operator_name_of_1_to_80_characters(client, operator: str) -> None:
    await seed(alarm_change())
    response = await client.post("/api/alarms/test-a1/ack", json={"operator": operator})
    assert (response.status_code, response.json()["error"]) == (422, "VALIDATION_ERROR")
    assert (await client.get("/api/alarms")).json()[0]["ack"] is None
