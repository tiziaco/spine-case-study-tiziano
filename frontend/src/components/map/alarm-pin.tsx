import { useMemo } from "react"
import { Marker, Tooltip } from "react-leaflet"

import type { AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { type HighlightReport, useHighlightWhileActive } from "@/lib/highlight"
import { alarmPinIcon } from "@/lib/map-style"
import { messages } from "@/lib/messages"
import { formatDuration } from "@/lib/time"

type AlarmPinProps = {
  object: PictureObject
  mark: AlarmMark
  label: number
  ring: boolean // its row is highlighted
  showLabel: boolean // the Next up alarm, or the highlighted one
  atMs: number | null // the clock of the picture on screen
  onHighlight: HighlightReport
}

// An alarmed object, drawn above the others. Hovering it highlights its row. Its label ("person 10 s") stays above
// the pin for the Next up and the highlighted alarm, and shows on hover for the others. Leaflet fixes a tooltip's
// `permanent` when it creates it, so the two kinds are two tooltips, keyed apart: switching remounts it.
export function AlarmPin({ object, mark, label, ring, showLabel, atMs, onHighlight }: AlarmPinProps) {
  const { alarm, look } = mark
  // Stable handlers, so react-leaflet does not rebind the marker's events every second; a pin that goes away while
  // hovered clears the highlight.
  const { onMouseEnter, onMouseLeave } = useHighlightWhileActive(alarm.id, onHighlight)
  const eventHandlers = useMemo(() => ({ mouseover: onMouseEnter, mouseout: onMouseLeave }), [onMouseEnter, onMouseLeave])
  const text = messages.alarms.pinLabel(object.object_class, formatDuration(alarm.opened_at_ms, atMs ?? alarm.last_seen_at_ms))
  return (
    <Marker
      position={[object.lat, object.lon]}
      icon={alarmPinIcon(label, look, ring)}
      zIndexOffset={1000}
      eventHandlers={eventHandlers}
    >
      {showLabel ? (
        <Tooltip key="label" permanent direction="top" offset={[0, -14]} className="alarm-label">
          {text}
        </Tooltip>
      ) : (
        <Tooltip key="hover" direction="top" offset={[0, -14]}>
          {text}
        </Tooltip>
      )}
    </Marker>
  )
}
