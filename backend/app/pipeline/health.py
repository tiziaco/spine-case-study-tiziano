"""Sensor health: the state each sensor is in, on the picture clock.

Only the type is here. The check itself (ok, booting, silent after 5 s) comes with the sensor-states branch;
until then every picture carries no sensor entries.
"""

from dataclasses import dataclass
from typing import Literal

from app.pipeline.clean import EpochMs

SensorState = Literal["ok", "booting", "silent"]


@dataclass(frozen=True, slots=True)
class SensorHealth:
    sensor: str
    state: SensorState
    since_ms: EpochMs  # picture clock: when the sensor entered this state
