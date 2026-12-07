import { CircleMarker, Tooltip } from "react-leaflet"

import type { AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { alarmedRadius, alarmStyle, objectRadius, objectStyle } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Keyed by id: a new position moves the existing marker (setLatLng) instead of remounting it.
// `alarmed` comes from the alarm list (alarmedObjects), so the map and the list are drawn from the same records.
export function ObjectMarkers({ objects, alarmed }: { objects: PictureObject[]; alarmed: Map<string, AlarmMark> }) {
  return objects.map((object) => {
    const look = alarmed.get(object.id)?.look
    return (
      <CircleMarker
        key={object.id}
        center={[object.lat, object.lon]}
        radius={look ? alarmedRadius : objectRadius}
        pathOptions={look ? alarmStyle[look] : objectStyle[object.object_class]}
      >
        <Tooltip>{messages.map.object(object.object_class, object.sensors)}</Tooltip>
      </CircleMarker>
    )
  })
}
