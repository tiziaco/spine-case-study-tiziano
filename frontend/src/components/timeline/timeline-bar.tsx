import { useEffect, useRef, useState } from "react"

import { Slider } from "@/components/ui/slider"
import type { TimelineRange } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatSiteTime, roundToSecond } from "@/lib/time"

// The screen asks for a picture once the thumb rests, never once per pixel.
const DEBOUNCE_MS = 150
// The thumb's width (`size-3` in components/ui/slider.tsx), which the slider keeps inside the track.
const THUMB_PX = 12

type TimelineBarProps = {
  range: TimelineRange | null // null: nothing to scrub over yet, the slider is disabled
  reviewAtMs: number | null // null = live
  timeZone: string
  onReview: (atMs: number | null) => void // null = back to live
}

// The slider over the saved pictures. It owns the thumb while the operator moves it: the thumb follows at once,
// and the screen only ever hears a T rounded to the second, 150 ms after the last move or at once on release.
// The right end is "now": a thumb released there returns to live.
export function TimelineBar({ range, reviewAtMs, timeZone, onReview }: TimelineBarProps) {
  const [movingMs, setMovingMs] = useState<number | null>(null) // the thumb while the operator moves it
  const next = useRef<number | null>(null) // what the pending send carries; null = live
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  if (range === null) {
    // The slider below is a new one: a drag on the old one never gets its release. Forget the thumb; a pending
    // send still goes, it is the operator's last T.
    if (movingMs !== null) setMovingMs(null)
    return (
      <div className="pb-5">
        <Slider value={[0]} min={0} max={1} disabled />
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

  return (
    <div className="flex items-center gap-4 pb-5 text-sm tabular-nums">
      <span className="shrink-0 text-muted-foreground">{formatSiteTime(range.fromMs, timeZone)}</span>
      <div className="relative grow">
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
      <span className="shrink-0">{messages.timeline.live(formatSiteTime(range.toMs, timeZone))}</span>
    </div>
  )
}
