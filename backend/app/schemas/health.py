from typing import Literal

from pydantic import BaseModel


class HealthOut(BaseModel):
    status: Literal["ok"]
    sse_clients: int
    # Stream connection state and pipeline counters (parsed, dropped, repaired, deduped) come with the pipeline.
