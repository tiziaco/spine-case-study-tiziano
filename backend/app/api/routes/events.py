import asyncio
from collections.abc import AsyncIterator

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.api.deps import BroadcasterDep

router = APIRouter()

KEEP_ALIVE_S = 15


@router.get("/events")
async def events(broadcaster: BroadcasterDep) -> StreamingResponse:
    """SSE stream. No Last-Event-ID replay: a reconnecting client re-reads the snapshot instead."""
    queue = broadcaster.subscribe()

    async def stream() -> AsyncIterator[str]:
        try:
            # A proxy may hold the headers until the first body byte (the Next dev rewrite does), and the
            # browser's EventSource only opens on those headers. A comment sends both right away.
            yield ": connected\n\n"
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), timeout=KEEP_ALIVE_S)
                except TimeoutError:
                    yield ": keep-alive\n\n"  # an idle stream still shows it is alive
                    continue
                if message is None:  # dropped by the broadcaster
                    return
                yield message
        finally:
            broadcaster.unsubscribe(queue)  # also runs when the client disconnects

    # no-transform: a proxy that compresses the stream buffers it, and the browser gets nothing. The Next dev
    # rewrite gzips by default and honours this; so does any well-behaved proxy on a real site.
    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store, no-transform"}
    )
