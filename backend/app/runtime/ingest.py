"""The sensor feed reader: one long GET on the replay server's NDJSON stream, reconnecting forever.

Each line goes to `live.ingest`, synchronously: the picture changes between two awaits, never across one.
Missed data while disconnected is gone (the feed is live).
"""

import asyncio
import logging

import httpx

from app.config import Settings
from app.pipeline.live import LiveState

logger = logging.getLogger(__name__)

MAX_BACKOFF_S = 30.0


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
                        live.ingest(line)
                logger.warning("stream_ended")  # the server closed it: stopped, or the recording is over
            except httpx.HTTPError as e:
                logger.warning("stream_disconnected", extra={"error": type(e).__name__})
            except Exception:
                # A bug, not bad data (the pipeline never raises on that). Log it loudly and keep reading:
                # an ingest task that dies leaves the operator a frozen picture.
                logger.exception("ingest_failed")
            live.stream_disconnected()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, MAX_BACKOFF_S)
