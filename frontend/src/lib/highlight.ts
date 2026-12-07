import { useEffect, useMemo, useRef, useState } from "react"

// What the operator is pointing at, shared by the list, the sensors popover and the map: an alarm (its row, card or
// pin) or a sensor (its popover row). The screen owns it; null when nothing is.
export type Highlight = { kind: "alarm" | "sensor"; id: string } | null

// Review state: the replayed time, and the alarm it came from (null when review was entered by dragging).
export type Review = { atMs: number; alarmId: string | null }

// What an element says about itself: `id` is pointed at (true) or no longer (false). The id comes with the release,
// so the screen clears only its own highlight (nextHighlight).
export type HighlightReport = (id: string, active: boolean) => void

export type HighlightHandlers = {
  onMouseEnter: () => void
  onMouseLeave: () => void
  onFocus: (event: { target: EventTarget }) => void
  onBlur: () => void
}

// The screen's highlight after a report. A release clears it only while it is still the released one: leaving pin A
// must not clear row B, which took the highlight meanwhile.
export function nextHighlight(prev: Highlight, reported: NonNullable<Highlight>, active: boolean): Highlight {
  if (active) return reported
  return prev?.kind === reported.kind && prev.id === reported.id ? null : prev
}

// Highlights `id` while the element is hovered or has keyboard focus, and says so again when `id` changes under the
// pointer (the next alarm takes the card). Keyboard focus only (:focus-visible): the focus a mouse click leaves on a
// button (Chrome, not Safari) would keep the highlight after the pointer has gone. Releases it when the element goes
// away while pointed at: an element that unmounts gets no mouseleave or blur, and the highlight would stick (a popover
// closed with Escape, a pin whose object left). The handlers are stable, so a map marker does not rebind its events
// every second.
export function useHighlightWhileActive(id: string, onHighlight: HighlightReport): HighlightHandlers {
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
    report.current(id, true)
    return () => report.current(id, false)
  }, [active, id])
  return useMemo(
    () => ({
      onMouseEnter: () => setHovered(true),
      onMouseLeave: () => setHovered(false),
      onFocus: ({ target }) => setFocused(target instanceof Element && target.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    }),
    [],
  )
}

// The alarm ringed in the sidebar: the hovered one, else the replayed one. A sensor highlight leaves the alarm slot
// empty, so the replayed alarm keeps its ring. The map never follows hover: it follows the replayed alarm only.
export function highlightedAlarmId(highlight: Highlight, review: Review | null): string | null {
  if (highlight?.kind === "alarm") return highlight.id
  return review?.alarmId ?? null
}
