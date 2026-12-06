from typing import Literal

from pydantic import BaseModel


class PipelineCountersOut(BaseModel):
    """Data-quality counters since the process started. Mirrors app/pipeline/clean.py (Counters)."""

    lines: int
    unparseable: int
    statuses: int
    detections: int
    invalid: int
    off_site: int
    ts_seconds: int
    swapped: int
    duplicates: int
    superseded: int
    out_of_order: int
    future_ts: int
    no_clock: int
    unknown_sensor: int
    expired: int
    alarm_changes_rejected: int  # alarm changes the database refused for good: dropped (runtime/ticker.py)


class StreamOut(BaseModel):
    connected: bool  # the sensor feed, not the browser's SSE connection
    connections: int  # successful connections since start; more than one means it reconnected


class HealthOut(BaseModel):
    status: Literal["ok"]
    sse_clients: int
    stream: StreamOut
    picture_at_ms: int | None  # the picture clock itself (LiveState.now_ms), not the snapshot's whole-second at_ms
    counters: PipelineCountersOut
