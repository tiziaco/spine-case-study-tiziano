import asyncio
import logging

from pydantic import BaseModel

logger = logging.getLogger(__name__)


class Broadcaster:
    """SSE fan-out. One bounded queue per client; publishing never blocks.

    A client that can't keep up is dropped: its EventSource reconnects and re-reads the snapshot.
    """

    def __init__(self, max_queue: int = 64) -> None:
        self._clients: set[asyncio.Queue[str | None]] = set()
        self._max_queue = max_queue

    @property
    def client_count(self) -> int:
        return len(self._clients)

    def subscribe(self) -> asyncio.Queue[str | None]:
        queue: asyncio.Queue[str | None] = asyncio.Queue(self._max_queue)
        self._clients.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[str | None]) -> None:
        self._clients.discard(queue)

    def publish(self, event: str, payload: BaseModel) -> None:
        message = f"event: {event}\ndata: {payload.model_dump_json()}\n\n"
        for queue in list(self._clients):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                self._drop(queue)

    def _drop(self, queue: asyncio.Queue[str | None]) -> None:
        self._clients.discard(queue)
        while not queue.empty():
            queue.get_nowait()
        queue.put_nowait(None)  # tells the stream to end
        logger.warning("sse_client_dropped")
