"""The sensor feed reader: one long GET on the replay server's NDJSON stream, reconnecting forever.

Each line goes to `live.ingest`, synchronously: the picture changes between two awaits, never across one.
Missed data while disconnected is gone (the feed is live). After each line the task logs the sensor state changes
the line's step found: the pipeline itself never logs.
"""

import asyncio
import logging

import httpx

from app.config import Settings
from app.pipeline.live import LiveState

logger = logging.getLogger(__name__)

MAX_BACKOFF_S = 30.0

# Level and event name per sensor state: event names are constants, never built from data.
SENSOR_EVENTS = {
    "silent": (logging.WARNING, "sensor_silent"),
    "booting": (logging.INFO, "sensor_booting"),
    "ok": (logging.INFO, "sensor_ok"),
}


def log_sensor_changes(live: LiveState) -> None:
    for change in live.take_sensor_changes():
        level, event = SENSOR_EVENTS[change.state]
        logger.log(level, event, extra={"sensor": change.sensor, "since_ms": change.since_ms})


async def run_ingest(settings: Settings, live: LiveState) -> None:
    backoff = 1.0
    timeout = httpx.Timeout(10.0)  # also a read timeout: 10 s without a line = stalled feed
    async with httpx.AsyncClient(timeout=timeout) as client:
        while True:
            try:
                async with client.stream("GET", settings.stream_url) as response:
                    response.raise_for_status()
                    live.stream_connected()
                    logger.info("stream_connected", extra={"url": settings.stream_url})
                    async for line in response.aiter_lines():
                        backoff = 1.0  # reset on data, not on connect (see backend-patterns.md)
                        try:
                            live.ingest(line)
                            log_sensor_changes(live)
                        except Exception:
                            # A bug, not bad data (the pipeline never raises on that). Log it loudly, skip the
                            # line and keep reading: a reconnect would lose the picture and what is sent meanwhile.
                            logger.exception("ingest_failed")
                logger.warning("stream_ended")  # the server closed it: stopped, or the recording is over
            except httpx.HTTPError as e:
                logger.warning("stream_disconnected", extra={"error": type(e).__name__})
            except Exception:
                # Anything else is a bug outside the pipeline. Reconnect: an ingest task that dies leaves the
                # operator a frozen picture.
                logger.exception("stream_failed")
            live.stream_disconnected()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, MAX_BACKOFF_S)
