import { Marker, Tooltip } from "react-leaflet"

import type { Alarm, AlarmLabels, AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import type { HighlightReport } from "@/lib/highlight"
import { focusedObjectIcon, objectIcon } from "@/lib/map-style"
import { messages } from "@/lib/messages"

import { AlarmPin } from "./alarm-pin"

type ObjectMarkersProps = {
  objects: PictureObject[]
  alarmed: Map<string, AlarmMark> // object id → its alarm (alarmedObjects)
  labels: AlarmLabels
  nextAlarmId: string | null // the Next up alarm
  highlightedAlarmId: string | null
  focusedObjectId: string | null // the object of the focused alarm, in the picture on screen
  focusedLabel: number | null // the focused alarm's number
  atMs: number | null // the clock of the picture on screen
  onHighlight: HighlightReport
  canSelect: (alarm: Alarm) => boolean // whether a click on its pin can select it
  onSelect: (alarm: Alarm) => void // a pin is clicked
}

// Keyed by id: a new position moves the existing marker (setLatLng) instead of remounting it.
// `alarmed` comes from the alarm list, so the map and the list are drawn from the same records.
export function ObjectMarkers({
  objects,
  alarmed,
  labels,
  nextAlarmId,
  highlightedAlarmId,
  focusedObjectId,
  focusedLabel,
  atMs,
  onHighlight,
  canSelect,
  onSelect,
}: ObjectMarkersProps) {
  return objects.map((object) => {
    const mark = alarmed.get(object.id)
    if (mark) {
      // Ringed and labelled when its own alarm is focused, or when it is the focused alarm's object (pinned for another).
      const highlighted = mark.alarm.id === highlightedAlarmId || object.id === focusedObjectId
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
          selectable={canSelect(mark.alarm)}
          onSelect={onSelect}
        />
      )
    }
    if (object.id === focusedObjectId) {
      // No mark: the focused alarm is not open here. Own key, so the ring (a className) is a new layer.
      return (
        <Marker key={`${object.id}-focused`} position={[object.lat, object.lon]} icon={focusedObjectIcon[object.object_class]}>
          {focusedLabel !== null && (
            <Tooltip permanent direction="top" offset={[0, -14]}>
              {messages.map.alarmTarget(focusedLabel)}
            </Tooltip>
          )}
        </Marker>
      )
    }
    return (
      <Marker key={object.id} position={[object.lat, object.lon]} icon={objectIcon[object.object_class]}>
        <Tooltip>{messages.map.object(object.object_class, object.sensors)}</Tooltip>
      </Marker>
    )
  })
}
