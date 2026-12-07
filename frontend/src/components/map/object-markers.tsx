import { Marker, Tooltip } from "react-leaflet"

import type { AlarmLabels, AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { objectIcon } from "@/lib/map-style"
import { messages } from "@/lib/messages"

import { AlarmPin } from "./alarm-pin"

type ObjectMarkersProps = {
  objects: PictureObject[]
  alarmed: Map<string, AlarmMark> // object id → its alarm (alarmedObjects)
  labels: AlarmLabels
  nextAlarmId: string | null // the Next up alarm
  highlightedAlarmId: string | null
  atMs: number | null // the clock of the picture on screen
  onHighlight: (alarmId: string | null) => void
}

// Keyed by id: a new position moves the existing marker (setLatLng) instead of remounting it.
// `alarmed` comes from the alarm list, so the map and the list are drawn from the same records.
export function ObjectMarkers({ objects, alarmed, labels, nextAlarmId, highlightedAlarmId, atMs, onHighlight }: ObjectMarkersProps) {
  return objects.map((object) => {
    const mark = alarmed.get(object.id)
    if (mark) {
      const highlighted = mark.alarm.id === highlightedAlarmId
      return (
        <AlarmPin
          key={object.id}
          object={object}
          mark={mark}
          label={labels.get(mark.alarm.id) ?? 0}
          ring={highlighted}
          showLabel={highlighted || mark.alarm.id === nextAlarmId}
          atMs={atMs}
          onHighlight={onHighlight}
        />
      )
    }
    return (
      <Marker key={object.id} position={[object.lat, object.lon]} icon={objectIcon[object.object_class]}>
        <Tooltip>{messages.map.object(object.object_class, object.sensors)}</Tooltip>
      </Marker>
    )
  })
}
