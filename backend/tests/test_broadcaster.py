from pydantic import BaseModel

from app.runtime.broadcaster import Broadcaster


class Ping(BaseModel):
    n: int


def test_publish_reaches_every_client() -> None:
    broadcaster = Broadcaster()
    a, b = broadcaster.subscribe(), broadcaster.subscribe()

    broadcaster.publish("ping", Ping(n=1))

    expected = 'event: ping\ndata: {"n":1}\n\n'
    assert a.get_nowait() == expected
    assert b.get_nowait() == expected


def test_slow_client_is_dropped_and_told_to_stop() -> None:
    broadcaster = Broadcaster(max_queue=2)
    slow = broadcaster.subscribe()

    for n in range(3):  # the third publish overflows the queue
        broadcaster.publish("ping", Ping(n=n))

    assert broadcaster.client_count == 0
    assert slow.get_nowait() is None  # the stream ends; EventSource reconnects and re-snapshots
    assert slow.empty()


def test_unsubscribed_client_gets_nothing() -> None:
    broadcaster = Broadcaster()
    queue = broadcaster.subscribe()
    broadcaster.unsubscribe(queue)

    broadcaster.publish("ping", Ping(n=1))

    assert queue.empty()
