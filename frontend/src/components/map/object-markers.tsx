import { CircleMarker, Tooltip } from "react-leaflet"

import type { PictureObject } from "@/lib/api/picture"
import { objectRadius, objectStyle } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Keyed by id: a new position moves the existing marker (setLatLng) instead of remounting it.
export function ObjectMarkers({ objects }: { objects: PictureObject[] }) {
  return objects.map((object) => (
    <CircleMarker
      key={object.id}
      center={[object.lat, object.lon]}
      radius={objectRadius}
      pathOptions={objectStyle[object.object_class]}
    >
      <Tooltip>{messages.map.object(object.object_class, object.sensors)}</Tooltip>
    </CircleMarker>
  ))
}
