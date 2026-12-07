import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import type { AlarmSpan } from "@/lib/api/alarms"
import type { TimelineRange } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatSiteTime, roundToSecond } from "@/lib/time"
import { cn } from "@/lib/utils"

// The screen asks for a picture once the thumb rests, never once per pixel.
const DEBOUNCE_MS = 150
// The thumb's width (`size-3` in components/ui/slider.tsx), which the slider keeps inside the track.
const THUMB_PX = 12

type TimelineBarProps = {
  range: TimelineRange | null // null: nothing to scrub over yet, the slider is disabled
  spans: AlarmSpan[] // the alarms over the range, in lanes (alarmSpans)
  reviewAtMs: number | null // null = live
  timeZone: string
  onReview: (atMs: number | null) => void // null = back to live
}

// The slider over the saved pictures. It owns the thumb while the operator moves it: the thumb follows at once,
// and the screen only ever hears a T rounded to the second, 150 ms after the last move or at once on release.
// The right end is "now": a thumb released there returns to live, and so does the Live button.
// Above the track, each alarm as a span from open to close (or now), numbered like its row and pin.
export function TimelineBar({ range, spans, reviewAtMs, timeZone, onReview }: TimelineBarProps) {
  const [movingMs, setMovingMs] = useState<number | null>(null) // the thumb while the operator moves it
  const next = useRef<number | null>(null) // what the pending send carries; null = live
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  // Back to live now: a pending send would take the operator back to the past.
  const goLive = () => {
    clearTimeout(timer.current)
    setMovingMs(null)
    onReview(null)
  }
  const liveButton = (
    <Button
      size="sm"
      variant="outline"
      className={cn("shrink-0 gap-1.5 rounded-full", reviewAtMs === null ? "text-ok" : "text-fg-muted")}
      onClick={goLive}
    >
      <span aria-hidden className={cn("size-2 rounded-full", reviewAtMs === null ? "bg-ok" : "bg-fg-muted")} />
      {messages.timeline.live}
    </Button>
  )

  if (range === null) {
    // The slider below is a new one: a drag on the old one never gets its release. Forget the thumb; a pending
    // send still goes, it is the operator's last T.
    if (movingMs !== null) setMovingMs(null)
    return (
      <div className="flex items-center gap-4 pt-8 pb-5">
        <div className="grow">
          <Slider value={[0]} min={0} max={1} disabled />
        </div>
        {liveButton}
      </div>
    )
  }

  // A move: the thumb follows at once, the screen hears 150 ms after the last one.
  const move = (value: number) => {
    const atMs = roundToSecond(value)
    next.current = atMs >= range.toMs ? null : atMs // the right end is "now", decided as the thumb moves
    setMovingMs(atMs)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onReview(next.current), DEBOUNCE_MS)
  }

  // Release: send now what the timer would have sent.
  const release = () => {
    clearTimeout(timer.current)
    setMovingMs(null)
    onReview(next.current)
  }

  // In live the thumb follows the right end. A T behind the left end (the operator stayed in review past
  // 15 minutes, or the backend restarted) puts the thumb at the left end; the label still names T.
  const labelMs = movingMs ?? reviewAtMs
  const thumbMs = Math.max(range.fromMs, labelMs ?? range.toMs)
  const fraction = (thumbMs - range.fromMs) / (range.toMs - range.fromMs)
  // Where a time sits on the track, as CSS: the thumb's centre runs from 6 px to 100% − 6 px (see the label below).
  const at = (ms: number) => `calc(${THUMB_PX / 2}px + ${(ms - range.fromMs) / (range.toMs - range.fromMs)} * (100% - ${THUMB_PX}px))`

  return (
    <div className="flex items-center gap-4 pt-8 pb-5 text-sm tabular-nums">
      <span className="shrink-0 font-mono text-xs text-fg-muted">{formatSiteTime(range.fromMs, timeZone)}</span>
      <div className="relative grow">
        {/* The alarm spans: lane 0 nearest the track, 4 px each, 2 px apart; the number above each start. A fixed
            height: three lanes and a number. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-full mb-1 h-7">
          {spans.map((span) => (
            <div
              key={span.alarmId}
              data-testid="alarm-span"
              data-lane={span.lane}
              className="absolute"
              style={{ left: at(span.startMs), right: `calc(100% - ${at(span.endMs)})`, bottom: span.lane * 6 }}
            >
              <div className={cn("h-1 min-w-1 rounded-full", span.open ? "bg-alarm" : "bg-fg-muted")} />
              <span className="absolute bottom-full left-0 mb-px font-mono text-[10px] leading-none text-fg-muted">
                {span.label}
              </span>
            </div>
          ))}
        </div>
        <Slider
          value={[thumbMs]}
          min={range.fromMs}
          max={range.toMs}
          step={1000}
          onValueChange={(value) => move(Array.isArray(value) ? value[0] : value)}
          onValueCommitted={release}
        />
        {labelMs !== null && (
          // At the thumb's centre: the slider keeps the thumb (12 px) inside the track, so its centre runs from 6 px
          // to 100% − 6 px. Shifted by the same fraction of its own width, so it never hangs past either end.
          <span
            className="absolute top-full mt-1 whitespace-nowrap"
            style={{
              left: `calc(${THUMB_PX / 2}px + ${fraction} * (100% - ${THUMB_PX}px))`,
              transform: `translateX(${-fraction * 100}%)`,
            }}
          >
            {formatSiteTime(labelMs, timeZone)}
          </span>
        )}
      </div>
      {liveButton}
    </div>
  )
}
