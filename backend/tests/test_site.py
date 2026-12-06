import httpx


async def test_site(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/site")
    assert response.status_code == 200
    body = response.json()

    assert body["timezone"] == "Europe/Berlin"
    assert [s["id"] for s in body["sensors"]] == ["tower-n", "tower-e", "tower-s", "tower-w", "rf-1", "rf-2"]
    tower_n = {"id": "tower-n", "kind": "camera", "name": "Tower N", "lat": 48.3139174, "lon": 11.9172}
    assert body["sensors"][0] == tower_n

    zones = {z["id"]: z for z in body["zones"]}
    assert list(zones) == ["restricted-core", "fuel-store", "north-approach"]
    assert zones["restricted-core"]["alarm_classes"] == ["drone", "person"]

    # restricted-core keeps its hole: outline plus one inner ring.
    assert zones["restricted-core"]["geometry"]["type"] == "Polygon"
    assert len(zones["restricted-core"]["geometry"]["coordinates"]) == 2

    # Only north-approach has a buffer, and it is wider than the zone.
    assert zones["restricted-core"]["buffer_geometry"] is None
    assert zones["fuel-store"]["buffer_geometry"] is None
    buffer = zones["north-approach"]["buffer_geometry"]
    zone_lats = [lat for _, lat in zones["north-approach"]["geometry"]["coordinates"][0]]
    buffer_lats = [lat for _, lat in buffer["coordinates"][0]]
    assert buffer["type"] == "Polygon"
    assert max(buffer_lats) > max(zone_lats) and min(buffer_lats) < min(zone_lats)
