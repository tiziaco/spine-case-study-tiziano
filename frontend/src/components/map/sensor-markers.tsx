import { memo } from "react"
import { CircleMarker, Tooltip } from "react-leaflet"

import type { Sensor } from "@/lib/api/site"
import { sensorRadius, sensorStyle } from "@/lib/map-style"

// Memoised, so the 1 Hz object updates in the same map don't re-render it.
export const SensorMarkers = memo(function SensorMarkers({ sensors }: { sensors: Sensor[] }) {
  return sensors.map((sensor) => (
    <CircleMarker
      key={sensor.id}
      center={[sensor.lat, sensor.lon]}
      radius={sensorRadius}
      pathOptions={sensorStyle[sensor.kind]}
    >
      <Tooltip permanent direction="right" offset={[sensorRadius + 2, 0]}>
        {sensor.id}
      </Tooltip>
    </CircleMarker>
  ))
})
