import { memo } from "react"
import { CircleMarker, Tooltip } from "react-leaflet"

import type { SensorHealth } from "@/lib/api/picture"
import type { Sensor } from "@/lib/api/site"
import { sensorRadius, sensorStyle } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Memoised: it re-renders only when the site, the sensor states or the highlighted sensors change, not with the 1 Hz
// object updates. A sensor with no state (no picture yet) looks ok.
// The style is given as the marker's own options, not `pathOptions`: Leaflet reads the class only when it creates
// the path, and react-leaflet applies `pathOptions` after that. So the key holds the look: a new look is a new marker.
export const SensorMarkers = memo(function SensorMarkers({
  sensors,
  states,
  highlightedIds,
}: {
  sensors: Sensor[]
  states: SensorHealth[]
  highlightedIds: readonly string[] // the sensors with a line to the focused object, and the hovered popover row
}) {
  return sensors.map((sensor) => {
    const state = states.find((health) => health.sensor === sensor.id)?.state ?? "ok"
    const highlighted = highlightedIds.includes(sensor.id)
    return (
      <CircleMarker
        key={`${sensor.id}:${state}:${highlighted}`}
        center={[sensor.lat, sensor.lon]}
        radius={sensorRadius}
        {...sensorStyle(state, highlighted)}
      >
        <Tooltip permanent direction="right" offset={[sensorRadius + 2, 0]}>
          {messages.map.sensor(sensor.id, state === "ok" ? null : state)}
        </Tooltip>
      </CircleMarker>
    )
  })
})
