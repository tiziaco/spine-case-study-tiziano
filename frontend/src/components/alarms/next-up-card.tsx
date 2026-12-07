import { LocateFixed } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Alarm } from "@/lib/api/alarms"
import { useHighlightWhileActive } from "@/lib/highlight"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

import { AlarmBadge } from "./alarm-badge"
import { ReplayButton } from "./replay-button"
import { SeenByChips } from "./seen-by-chips"
import { useAcknowledge } from "./use-acknowledge"

type NextUpCardProps = {
  alarm: Alarm // the oldest unacknowledged alarm, open or closed
  label: number
  zoneName: string
  timeZone: string
  atMs: number | null // the live picture clock
  highlighted: boolean
  onHighlight: (alarmId: string | null) => void
  onShowOnMap: (alarm: Alarm) => void
  replayStartMs: number | null // null: opened before the timeline's left end
  replaying: boolean // this alarm is the one being replayed
  onReplay: (alarm: Alarm) => void
  detecting: readonly string[] | null // who sees it now (live); null in review
}

// How long a new card ignores Acknowledge: the second click of a double-click on the previous card's button must not
// acknowledge the alarm that has just taken its place, unseen. Wall clock on purpose: it is about the hand, not the
// picture.
export const ARM_MS = 500

// The one alarm to act on now, large. The queue keys it by alarm, so a new alarm is a new card. The card itself is not clickable: an Acknowledge button inside a clickable
// card invites misclicks. A closed alarm's duration stops at its close, and its close reason replaces "unacknowledged".
export function NextUpCard({
  alarm,
  label,
  zoneName,
  timeZone,
  atMs,
  highlighted,
  onHighlight,
  onShowOnMap,
  replayStartMs,
  replaying,
  onReplay,
  detecting,
}: NextUpCardProps) {
  const { acknowledge, isPending } = useAcknowledge(alarm)
  const highlightHandlers = useHighlightWhileActive(alarm.id, onHighlight)
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_MS)
    return () => clearTimeout(timer)
  }, [])
  const time = (ms: number) => formatSiteTime(ms, timeZone)
  const untilMs = alarm.closed_at_ms ?? atMs ?? alarm.last_seen_at_ms
  return (
    <article
      data-highlighted={highlighted}
      className={cn(
        "space-y-3 rounded-[10px] border border-alarm/55 bg-alarm/10 p-4.5",
        highlighted && "ring-2 ring-alarm/60",
      )}
      {...highlightHandlers}
    >
      <div className="flex items-start gap-3">
        <AlarmBadge label={label} tone="unacknowledged" size="lg" />
        <div className="min-w-0 grow">
          <h3 className="truncate text-[22px] leading-tight font-semibold">{zoneName}</h3>
          <p className="text-sm text-fg-muted">
            {/* The message with the time left out, then the time in mono. */}
            {messages.alarms.entered(alarm.object_class, "")}
            <span className="font-mono whitespace-nowrap">{time(alarm.opened_at_ms)}</span>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-2xl font-semibold text-alarm-text tabular-nums">
            {formatDuration(alarm.opened_at_ms, untilMs)}
          </p>
          <p className="text-xs text-fg-muted">
            {alarm.closed_at_ms !== null && alarm.close_reason !== null
              ? messages.alarms.closedAt(alarm.close_reason, time(alarm.closed_at_ms))
              : messages.alarms.unacknowledged}
          </p>
        </div>
      </div>
      <SeenByChips sensors={alarm.sensors} detecting={detecting} />
      <div className="flex gap-2">
        <Button
          className="h-11 flex-1 bg-alarm text-base font-semibold text-on-alarm hover:bg-alarm/85"
          disabled={isPending}
          onClick={() => armed && acknowledge()}
        >
          {messages.alarms.acknowledge}
        </Button>
        <ReplayButton label={label} startMs={replayStartMs} pressed={replaying} size="lg" onReplay={() => onReplay(alarm)} />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="outline" className="size-11" aria-label={messages.alarms.showOnMap} onClick={() => onShowOnMap(alarm)} />
            }
          >
            <LocateFixed className="size-5" />
          </TooltipTrigger>
          <TooltipContent>{messages.alarms.showOnMap}</TooltipContent>
        </Tooltip>
      </div>
    </article>
  )
}
