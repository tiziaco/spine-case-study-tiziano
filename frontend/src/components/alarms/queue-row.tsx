import { Button } from "@/components/ui/button"
import type { Alarm } from "@/lib/api/alarms"
import { type HighlightReport, useHighlightWhileActive } from "@/lib/highlight"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

import { AlarmBadge, badgeTone } from "./alarm-badge"
import { ObjectPill } from "./object-pill"
import { ReplayButton, replayOnClick } from "./replay-button"
import { useAcknowledge } from "./use-acknowledge"

type QueueRowProps = {
  alarm: Alarm
  label: number
  zoneName: string
  timeZone: string
  atMs: number | null // the live picture clock
  highlighted: boolean
  onHighlight: HighlightReport
  group: "waiting" | "inHand" | "closed"
  replayStartMs: number | null // null: opened before the timeline's left end
  replaying: boolean // this alarm is the one being replayed
  onReplay: (alarm: Alarm) => void
}

// One alarm in the queue below the Next up card. Ack while unacknowledged; then who acknowledged it; once closed,
// why and when. Replay before Ack, small and muted so it does not compete with it. A click on the row outside its
// buttons replays it, like the Next up card (replayOnClick).
export function QueueRow({
  alarm,
  label,
  zoneName,
  timeZone,
  atMs,
  highlighted,
  onHighlight,
  group,
  replayStartMs,
  replaying,
  onReplay,
}: QueueRowProps) {
  const { acknowledge, isPending } = useAcknowledge(alarm)
  const highlightHandlers = useHighlightWhileActive(alarm.id, onHighlight)
  const time = (ms: number) => formatSiteTime(ms, timeZone)
  const untilMs = alarm.closed_at_ms ?? atMs ?? alarm.last_seen_at_ms
  return (
    <li
      data-alarm={alarm.id}
      data-group={group}
      data-highlighted={highlighted}
      className={cn(
        "space-y-0.5 rounded-lg bg-raised px-3 py-2 text-sm",
        highlighted && "ring-1 ring-alarm/60",
        replayStartMs !== null && "cursor-pointer",
      )}
      {...highlightHandlers}
      onClick={replayOnClick(replayStartMs, () => onReplay(alarm))}
    >
      <div className="flex items-center gap-2.5">
        <AlarmBadge label={label} tone={badgeTone(alarm)} size="sm" />
        <div className="min-w-0 grow">
          <p className="truncate font-medium">{zoneName}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            <ObjectPill objectClass={alarm.object_class} size="sm" />
            <span className="font-mono whitespace-nowrap">{time(alarm.opened_at_ms)}</span>
          </p>
        </div>
        <span className="font-mono whitespace-nowrap text-fg-muted tabular-nums">{formatDuration(alarm.opened_at_ms, untilMs)}</span>
        <ReplayButton label={label} startMs={replayStartMs} pressed={replaying} size="sm" onReplay={() => onReplay(alarm)} />
        {alarm.ack === null && (
          // The outline variant's hover and dark classes would grey it: each is overridden.
          <Button
            size="sm"
            variant="outline"
            className="border-alarm/60 text-alarm-text hover:text-alarm-text dark:border-alarm/60"
            disabled={isPending}
            onClick={acknowledge}
          >
            {messages.alarms.ack}
          </Button>
        )}
      </div>
      {alarm.closed_at_ms !== null && alarm.close_reason !== null && (
        <p className="pl-8.5 text-xs text-fg-muted">{messages.alarms.closedAt(alarm.close_reason, time(alarm.closed_at_ms))}</p>
      )}
      {alarm.ack && (
        <p className="pl-8.5 text-xs text-fg-muted">
          {messages.alarms.acknowledgedBy(alarm.ack.operator, time(alarm.ack.acked_at_ms))}
        </p>
      )}
    </li>
  )
}
