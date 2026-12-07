import { CircleMarker, Marker, Tooltip } from "react-leaflet"

import type { AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { alarmedRadius, alarmStyle, objectIcon } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Keyed by id: a new position moves the existing marker (setLatLng) instead of remounting it.
// `alarmed` comes from the alarm list (alarmedObjects), so the map and the list are drawn from the same records.
export function ObjectMarkers({ objects, alarmed }: { objects: PictureObject[]; alarmed: Map<string, AlarmMark> }) {
  return objects.map((object) => {
    const tooltip = <Tooltip>{messages.map.object(object.object_class, object.sensors)}</Tooltip>
    const look = alarmed.get(object.id)?.look
    return look ? (
      <CircleMarker key={object.id} center={[object.lat, object.lon]} radius={alarmedRadius} pathOptions={alarmStyle[look]}>
        {tooltip}
      </CircleMarker>
    ) : (
      <Marker key={object.id} position={[object.lat, object.lon]} icon={objectIcon[object.object_class]}>
        {tooltip}
      </Marker>
    )
  })
}
