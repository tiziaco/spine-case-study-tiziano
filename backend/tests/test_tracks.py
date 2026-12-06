"""TrackStore: picture-clock time (`seen_ms`) drives expiry, the sensor's own `ts` drives ordering."""

import pytest

from app.pipeline.clean import Counters
from app.pipeline.tracks import TrackStore
from tests.lines import T0, TIMEOUT_MS, cleaned, detection

RF2 = dict(sensor="rf-2", track_id="RF-2-1", cls="drone", pos_sigma_m=8.0)


@pytest.fixture
def store() -> tuple[TrackStore, Counters]:
    counters = Counters()
    return TrackStore(TIMEOUT_MS, counters), counters


def test_update_returns_the_track_only_when_it_starts_one(store) -> None:
    tracks, _ = store
    first = tracks.update(cleaned(detection("n-1", ts=T0)), now_ms=T0)
    assert first is not None and first.object_id == ""
    assert tracks.update(cleaned(detection("n-2", ts=T0 + 1000)), now_ms=T0 + 1000) is None
    assert tracks.update(cleaned(detection("n-0", ts=T0 - 1000)), now_ms=T0 + 1000) is None  # late: not applied


def test_seen_ms_is_the_ts_capped_at_the_clock(store) -> None:
    tracks, _ = store
    ahead = tracks.update(cleaned(detection("r-1", ts=T0 + 1900, **RF2)), now_ms=T0)
    late = tracks.update(cleaned(detection("n-1", ts=T0 - 400)), now_ms=T0)
    assert (ahead.ts, ahead.seen_ms) == (T0 + 1900, T0)  # ts stays as sent
    assert (late.ts, late.seen_ms) == (T0 - 400, T0 - 400)


def test_a_track_ahead_of_the_clock_expires_on_seen_ms(store) -> None:
    tracks, counters = store
    tracks.update(cleaned(detection("r-1", ts=T0 + 1900, **RF2)), now_ms=T0)
    tracks.expire(T0 + TIMEOUT_MS)  # silent exactly the timeout: still there
    assert len(list(tracks.tracks())) == 1
    tracks.expire(T0 + TIMEOUT_MS + 1)  # by ts it would live 1.9 s longer
    assert list(tracks.tracks()) == [] and counters.expired == 1


def test_a_track_keeps_the_accuracy_of_its_latest_detection(store) -> None:
    tracks, _ = store
    track = tracks.update(cleaned(detection("n-1", ts=T0)), now_ms=T0)
    tracks.update(cleaned(detection("n-2", ts=T0 + 1000, bearing_deg=90.0, range_sigma_m=7.0)), now_ms=T0 + 1000)
    assert (track.bearing_deg, track.sigma_along_m, track.seen_ms) == (90.0, 7.0, T0 + 1000)


def test_the_store_itself_refuses_to_extend_a_silent_track(store) -> None:
    # A reused track ID (#13) between two sweeps: update() checks on its own, on the sensor's own ts.
    tracks, counters = store
    w = dict(sensor="tower-w", track_id="W-0101")
    first = tracks.update(cleaned(detection("w-1", ts=T0, cls="person", **w)), now_ms=T0)
    later = T0 + TIMEOUT_MS + 1
    second = tracks.update(cleaned(detection("w-2", ts=later, cls="vehicle", **w)), now_ms=later)
    assert second is not None and second is not first and second.object_class == "vehicle"
    assert list(tracks.tracks()) == [second] and counters.expired == 1
