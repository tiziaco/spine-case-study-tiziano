"""The 1 Hz writer and publisher. Every `tick_interval_s`, three steps, in this order:

1. Persist each pending alarm change (pipeline/live.py), each in its own transaction, oldest first.
2. Publish every alarm whose row changed, read back from the database: only the database knows the ack.
3. Publish the picture stored by the pipeline's last step as a `tracks` event. The ticker builds nothing.

Publish after commit, so a client never sees an alarm the database does not have. The ticker is the only
publisher of `alarm` events: the ack route hands its id over through `changed_alarms`. Publishing never blocks:
the broadcaster drops a client that can't keep up. A failed step never stops the next: the picture goes out
every tick, so a database problem never looks like a stale sensor feed.
"""

import asyncio
import logging
import time
from dataclasses import asdict

from sqlalchemy.exc import OperationalError
from starlette.datastructures import State

from app.config import Settings
from app.db.session import transaction
from app.schemas.alarm import AlarmOut
from app.services.alarms import alarm_service
from app.services.picture import picture_service

logger = logging.getLogger(__name__)

STATS_EVERY_S = 60.0


async def tick(state: State) -> None:
    # 1. Persist. Each change in its own transaction, oldest first.
    for change in state.live.pending_alarm_changes():  # a copy: nothing is removed yet
        try:
            async with transaction(state.session_factory) as session:
                await alarm_service.apply_change(session, change)
        except OperationalError:
            break  # transient (locked, disk): retry next tick
        except Exception:
            logger.exception("alarm_change_rejected", extra={"alarm_id": change.alarm_id})
            state.live.drop_alarm_change(change, rejected=True)  # would fail forever: drop it, loudly
            continue
        state.live.drop_alarm_change(change)  # committed; a newer change queued meanwhile stays
        state.changed_alarms.add(change.alarm_id)

    # 2. Publish every alarm whose row changed, read back from the DB. The ack route holds this same set object,
    #    so empty it in place: a new set would leave a late ack id in one nobody reads.
    ids = set(state.changed_alarms)
    state.changed_alarms.clear()
    if ids:
        try:
            async with transaction(state.session_factory) as session:
                alarms = await alarm_service.get_many(session, ids)
        except Exception:
            logger.exception("alarm_publish_failed", extra={"alarm_ids": sorted(ids)})
            state.changed_alarms |= ids  # not published: try again next tick, but still publish the picture
            alarms = []
        for alarm in alarms:
            state.broadcaster.publish("alarm", AlarmOut.model_validate(alarm))

    # 3. Publish the picture the pipeline's last step stored. The picture service makes the API shape, the same
    #    one GET /api/snapshot returns.
    state.broadcaster.publish("tracks", picture_service.live(state.live))


async def run_ticker(settings: Settings, state: State) -> None:
    stats_at = time.monotonic()
    while True:
        await asyncio.sleep(settings.tick_interval_s)
        try:
            await tick(state)
        except Exception:  # CancelledError is not an Exception: shutdown still stops the loop
            logger.exception("tick_failed")
        if time.monotonic() - stats_at >= STATS_EVERY_S:  # wall clock: this paces a log line, not the picture
            stats_at = time.monotonic()
            logger.info("pipeline_stats", extra={"counters": asdict(state.live.counters)})
