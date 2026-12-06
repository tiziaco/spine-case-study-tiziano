import { memo } from "react"
import { CircleMarker, Tooltip } from "react-leaflet"

import type { SensorHealth } from "@/lib/api/picture"
import type { Sensor } from "@/lib/api/site"
import { sensorBootingStyle, sensorRadius, sensorSilentStyle, sensorStyle } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Memoised: it re-renders only when the site or the sensor states change, not with the 1 Hz object updates.
// A sensor with no state (no picture yet) looks ok.
export const SensorMarkers = memo(function SensorMarkers({
  sensors,
  states,
}: {
  sensors: Sensor[]
  states: SensorHealth[]
}) {
  return sensors.map((sensor) => {
    const state = states.find((health) => health.sensor === sensor.id)?.state ?? "ok"
    const style =
      state === "silent"
        ? sensorSilentStyle
        : state === "booting"
          ? sensorBootingStyle[sensor.kind]
          : sensorStyle[sensor.kind]
    return (
      <CircleMarker key={sensor.id} center={[sensor.lat, sensor.lon]} radius={sensorRadius} pathOptions={style}>
        <Tooltip permanent direction="right" offset={[sensorRadius + 2, 0]}>
          {messages.map.sensor(sensor.id, state === "ok" ? null : state)}
        </Tooltip>
      </CircleMarker>
    )
  })
})
