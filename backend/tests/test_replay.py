"""The whole recording through LiveState, synchronously, in arrival order. Runs in about half a second."""

from pathlib import Path

import pytest

from app.pipeline.clean import Counters, distance_m
from app.pipeline.live import LiveState
from app.services.site import site_service


@pytest.fixture(scope="module")
def replayed(data_dir: Path) -> tuple[LiveState, float]:
    centre = site_service.centre(site_service.site_out(data_dir, site_service.load_zones(data_dir)))
    live = LiveState(centre, track_timeout_ms=10_000)
    furthest_m = 0.0
    for i, raw in enumerate((data_dir / "replay.txt").read_text().splitlines()):
        live.ingest(raw.partition("\t")[2])  # <arrival seconds>\t<message>, as the replay server sends it
        if i % 500 == 0:
            furthest_m = max([furthest_m, *(distance_m(centre, (o.lat, o.lon)) for o in live.objects())])
    return live, furthest_m


def test_counters_match_the_clean_set_table(replayed: tuple[LiveState, float]) -> None:
    c: Counters = replayed[0].counters
    # data-notes §A: 64,434 lines, 3 unparseable (#1), 60,856 detections, 3,575 heartbeats.
    assert (c.lines, c.unparseable, c.detections, c.statuses) == (64_434, 3, 60_856, 3_575)
    # The clean-set table, step by step.
    assert c.detections - c.invalid == 60_853  # drop rows without a position (#3)
    assert c.swapped == 42  # swap lat/lon back (#4)
    assert c.detections - c.invalid - c.duplicates == 59_706  # first valid copy of each msg_id (#5)
    assert c.detections - c.invalid - c.duplicates - c.superseded == 59_704  # highest rev (#6)
    assert c.off_site == 0
    assert c.ts_seconds == 825  # rf-2 after its reboot (#2)


def test_every_object_stays_on_site(replayed: tuple[LiveState, float]) -> None:
    # Sampled every 500 lines. A swapped frame left in place would put an object ~4,000 km away (#4).
    assert replayed[1] < 2_000


def test_the_picture_ends_at_the_end_of_the_recording(replayed: tuple[LiveState, float]) -> None:
    live = replayed[0]
    assert live.now_ms is not None and live.now_ms - 1_792_889_400_000 == pytest.approx(1_200_000, abs=5_000)
