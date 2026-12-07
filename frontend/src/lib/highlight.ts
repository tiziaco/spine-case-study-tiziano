import { useEffect, useMemo, useRef, useState } from "react"

// What the operator is pointing at, shared by the list, the sensors popover and the map: an alarm (its row, card or
// pin) or a sensor (its popover row). The screen owns it; null when nothing is.
export type Highlight = { kind: "alarm" | "sensor"; id: string } | null

// Review state: the replayed time, and the alarm it came from (null when review was entered by dragging).
export type Review = { atMs: number; alarmId: string | null }

export type HighlightHandlers = {
  onMouseEnter: () => void
  onMouseLeave: () => void
  onFocus: () => void
  onBlur: () => void
}

// Highlights `id` while the element is hovered or focused, and says so again when `id` changes under the pointer
// (the next alarm takes the card). Clears it when the element goes away while pointed at: an element that unmounts
// gets no mouseleave or blur, and the highlight would stick (a popover closed with Escape, a pin whose object left).
// The handlers are stable, so a map marker does not rebind its events every second.
export function useHighlightWhileActive(id: string, onHighlight: (id: string | null) => void): HighlightHandlers {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const active = hovered || focused
  // The latest callback, read by the effect: the screen passes a new function every render, which must not re-run it.
  const report = useRef(onHighlight)
  useEffect(() => {
    report.current = onHighlight
  })
  useEffect(() => {
    if (!active) return
    report.current(id)
    return () => report.current(null)
  }, [active, id])
  return useMemo(
    () => ({
      onMouseEnter: () => setHovered(true),
      onMouseLeave: () => setHovered(false),
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
    }),
    [],
  )
}

// Hover wins over the replayed alarm; a sensor highlight leaves the alarm slot empty, so the replay still shows.
export function focusedAlarmId(highlight: Highlight, review: Review | null): string | null {
  if (highlight?.kind === "alarm") return highlight.id
  return review?.alarmId ?? null
}
