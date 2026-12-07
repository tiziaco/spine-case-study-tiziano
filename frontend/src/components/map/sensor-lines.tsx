import { Polyline } from "react-leaflet"

import type { PictureObject } from "@/lib/api/picture"
import type { Sensor } from "@/lib/api/site"
import { sensorLineStyle } from "@/lib/map-style"

// A straight line from each sensor detecting the focused alarm's object (its `fresh_sensors`, in the picture on
// screen) to the object. Nothing with no focused object. The style is the line's own options, as for the sensor
// markers; it never changes, so the key holds only who is linked: the points update in place every second.
export function SensorLines({
  sensors,
  object,
  alarmId,
}: {
  sensors: Sensor[]
  object: PictureObject | null // the focused alarm's object, in the picture on screen
  alarmId: string | null // the focused alarm
}) {
  if (object === null || alarmId === null) return null
  return object.fresh_sensors.map((sensorId) => {
    const sensor = sensors.find((s) => s.id === sensorId)
    if (!sensor) return null // not on the site: nowhere to draw from
    return (
      <Polyline
        key={`${alarmId}:${sensorId}`}
        positions={[
          [sensor.lat, sensor.lon],
          [object.lat, object.lon],
        ]}
        {...sensorLineStyle}
      />
    )
  })
}
