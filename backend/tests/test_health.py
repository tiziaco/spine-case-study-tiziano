import httpx

from app.main import app


async def test_health(client: httpx.AsyncClient) -> None:
    app.state.live.ingest("not json")
    response = await client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["sse_clients"] == 0
    assert body["stream"] == {"connected": False, "connections": 0}  # ingest is disabled in tests
    assert body["picture_at_ms"] is None
    assert body["counters"]["lines"] == 1 and body["counters"]["unparseable"] == 1
    assert body["counters"]["alarm_changes_rejected"] == 0
