import { LocateFixed } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Alarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

import { AlarmBadge } from "./alarm-badge"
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
}

// The one alarm to act on now, large. The card itself is not clickable: an Acknowledge button inside a clickable
// card invites misclicks. A closed alarm's duration stops at its close, and its close reason replaces "unacknowledged".
export function NextUpCard({ alarm, label, zoneName, timeZone, atMs, highlighted, onHighlight, onShowOnMap }: NextUpCardProps) {
  const { acknowledge, isPending } = useAcknowledge(alarm)
  const time = (ms: number) => formatSiteTime(ms, timeZone)
  const untilMs = alarm.closed_at_ms ?? atMs ?? alarm.last_seen_at_ms
  return (
    <article
      data-highlighted={highlighted}
      className={cn(
        "space-y-3 rounded-[10px] border border-alarm/55 bg-alarm/10 p-4.5",
        highlighted && "ring-2 ring-alarm/60",
      )}
      onMouseEnter={() => onHighlight(alarm.id)}
      onMouseLeave={() => onHighlight(null)}
      onFocus={() => onHighlight(alarm.id)}
      onBlur={() => onHighlight(null)}
    >
      <div className="flex items-start gap-3">
        <AlarmBadge label={label} tone="unacknowledged" size="lg" />
        <div className="min-w-0 grow">
          <h3 className="truncate text-[22px] leading-tight font-semibold">{zoneName}</h3>
          <p className="text-sm text-fg-muted">
            {/* The message with the time left out, then the time in mono. */}
            {messages.alarms.entered(alarm.object_class, "")}
            <span className="font-mono">{time(alarm.opened_at_ms)}</span>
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
      <p className="text-sm text-fg-muted">{messages.alarms.seenBy(alarm.sensors)}</p>
      <div className="flex gap-2">
        <Button
          className="h-11 flex-1 bg-alarm text-base font-semibold text-on-alarm hover:bg-alarm/85"
          disabled={isPending}
          onClick={acknowledge}
        >
          {messages.alarms.acknowledge}
        </Button>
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
