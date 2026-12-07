import type { LeafletKeyboardEvent } from "leaflet"
import { useEffect, useMemo, useRef } from "react"
import { Marker, Tooltip } from "react-leaflet"

import type { Alarm, AlarmMark } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { type HighlightReport, useHighlightWhileActive } from "@/lib/highlight"
import { alarmPinIcon } from "@/lib/map-style"
import { messages } from "@/lib/messages"
import { formatDuration } from "@/lib/time"

type AlarmPinProps = {
  object: PictureObject
  mark: AlarmMark
  label: number
  ring: boolean // its alarm is the replayed one, or its object is
  showLabel: boolean // the Next up alarm, or the replayed one
  atMs: number | null // the clock of the picture on screen
  onHighlight: HighlightReport
  selectable: boolean // a click selects its alarm (replays it)
  onSelect: (alarm: Alarm) => void
}

// An alarmed object, drawn above the others. Hovering it highlights its row, and nothing else on the map; clicking it
// selects its alarm, when it can be. Its label ("person 10 s") stays above the pin for the Next up and the replayed
// alarm, and shows on hover for the others, with "click to replay" when a click selects it. Leaflet fixes a tooltip's
// `permanent` when it creates it, so the two kinds are two tooltips, keyed apart: switching remounts it.
export function AlarmPin({ object, mark, label, ring, showLabel, atMs, onHighlight, selectable, onSelect }: AlarmPinProps) {
  const { alarm, look } = mark
  // Stable handlers, so react-leaflet does not rebind the marker's events every second; a pin that goes away while
  // hovered clears the highlight.
  const { onMouseEnter, onMouseLeave } = useHighlightWhileActive(alarm.id, onHighlight)
  // The latest click action, read by the stable handler: the screen passes a new onSelect every render.
  const select = useRef<() => void>(() => {})
  useEffect(() => {
    select.current = () => {
      if (selectable) onSelect(alarm)
    }
  })
  // Leaflet makes the pin focusable (Tab) but turns Enter into a click only for a marker with a popup: Enter is ours.
  const eventHandlers = useMemo(
    () => ({
      mouseover: onMouseEnter,
      mouseout: onMouseLeave,
      click: () => select.current(),
      keypress: (event: LeafletKeyboardEvent) => {
        if (event.originalEvent.key === "Enter") select.current()
      },
    }),
    [onMouseEnter, onMouseLeave],
  )
  // Out of its zone: how long ago it left. Otherwise: how long it has been inside.
  const leftAtMs = look === "left" ? alarm.closed_at_ms : null
  const left = leftAtMs !== null
  const text = left
    ? messages.alarms.pinLeftLabel(object.object_class, formatDuration(leftAtMs, atMs ?? leftAtMs))
    : messages.alarms.pinLabel(object.object_class, formatDuration(alarm.opened_at_ms, atMs ?? alarm.last_seen_at_ms))
  return (
    <Marker
      position={[object.lat, object.lon]}
      icon={alarmPinIcon(label, look, ring)}
      zIndexOffset={1000}
      eventHandlers={eventHandlers}
    >
      {showLabel ? (
        // Leaflet reads a tooltip's className only when it creates it: a new look is a new tooltip (the key).
        <Tooltip
          key={left ? "label-left" : "label"}
          permanent
          direction="top"
          offset={[0, -14]}
          className={left ? "alarm-label alarm-label--left" : "alarm-label"}
        >
          {text}
        </Tooltip>
      ) : (
        <Tooltip key="hover" direction="top" offset={[0, -14]}>
          {selectable ? `${text} · ${messages.alarms.pinSelectHint}` : text}
        </Tooltip>
      )}
    </Marker>
  )
}
