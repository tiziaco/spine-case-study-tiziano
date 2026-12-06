import { CircleMarker, Tooltip } from "react-leaflet"

import type { Sensor } from "@/lib/api/site"
import { sensorRadius, sensorStyle } from "@/lib/map-style"

export function SensorMarkers({ sensors }: { sensors: Sensor[] }) {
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
}
