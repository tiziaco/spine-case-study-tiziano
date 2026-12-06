"""The 1 Hz publisher: every `tick_interval_s`, send the live picture to every SSE client as a `tracks` event.
It publishes the picture stored by the pipeline's last step (pipeline/live.py) and builds nothing itself.

The alarm steps (persist pending changes, publish changed alarms; backend-patterns.md, "Ticker") come first in
the tick once alarms exist. Publishing never blocks: the broadcaster drops a client that can't keep up.
"""

import asyncio
import logging
import time
from dataclasses import asdict

from starlette.datastructures import State

from app.config import Settings
from app.services.picture import picture_service

logger = logging.getLogger(__name__)

STATS_EVERY_S = 60.0


def tick(state: State) -> None:
    state.broadcaster.publish("tracks", picture_service.live(state.live))


async def run_ticker(settings: Settings, state: State) -> None:
    stats_at = time.monotonic()
    while True:
        await asyncio.sleep(settings.tick_interval_s)
        try:
            tick(state)
        except Exception:  # CancelledError is not an Exception: shutdown still stops the loop
            logger.exception("tick_failed")
        if time.monotonic() - stats_at >= STATS_EVERY_S:  # wall clock: this paces a log line, not the picture
            stats_at = time.monotonic()
            logger.info("pipeline_stats", extra={"counters": asdict(state.live.counters)})
