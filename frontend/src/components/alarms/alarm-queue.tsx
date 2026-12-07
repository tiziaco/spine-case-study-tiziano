import { ChevronDown } from "lucide-react"
import type { ReactNode } from "react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Skeleton } from "@/components/ui/skeleton"
import { type Alarm, type AlarmLabels, type QueueGroups, replayStart } from "@/lib/api/alarms"
import type { TimelineRange } from "@/lib/api/picture"
import type { Site } from "@/lib/api/site"
import type { HighlightReport } from "@/lib/highlight"
import { messages } from "@/lib/messages"

import { NextUpCard } from "./next-up-card"
import { QueueRow } from "./queue-row"

type AlarmQueueProps = {
  groups: QueueGroups | undefined // undefined while the alarms load
  site: Site | undefined // zone names and the timezone
  atMs: number | null // the live picture clock: durations
  labels: AlarmLabels
  highlightedAlarmId: string | null // the focused alarm: hovered, else the replayed one
  onHighlight: HighlightReport
  onShowOnMap: (alarm: Alarm) => void
  range: TimelineRange | null // the timeline's: where each alarm's replay can start
  replayingAlarmId: string | null
  onReplay: (alarm: Alarm) => void
  nextDetecting: readonly string[] | null // the Next up object's sensors now; null in review
}

// The alarms as a work queue: Next up (the oldest unacknowledged), Waiting (the other unacknowledged), In hand
// (acknowledged, still open), Closed (acknowledged and closed, folded). The screen computes the groups, because the
// map needs the Next up alarm too.
export function AlarmQueue({
  groups,
  site,
  atMs,
  labels,
  highlightedAlarmId,
  onHighlight,
  onShowOnMap,
  range,
  replayingAlarmId,
  onReplay,
  nextDetecting,
}: AlarmQueueProps) {
  if (!groups || !site) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-40" />
        <Skeleton className="h-12" />
      </div>
    )
  }
  // A zone missing from the site (the file changed since the alarm was stored) shows its id.
  const zoneName = (alarm: Alarm) => site.zones.find((zone) => zone.id === alarm.zone_id)?.name ?? alarm.zone_id
  const row = (alarm: Alarm, group: "waiting" | "inHand" | "closed") => (
    <QueueRow
      key={alarm.id}
      alarm={alarm}
      label={labels.get(alarm.id) ?? 0}
      zoneName={zoneName(alarm)}
      timeZone={site.timezone}
      atMs={atMs}
      highlighted={alarm.id === highlightedAlarmId}
      onHighlight={onHighlight}
      group={group}
      replayStartMs={replayStart(alarm, range)}
      replaying={alarm.id === replayingAlarmId}
      onReplay={onReplay}
    />
  )
  const { next, waiting, inHand, closed } = groups
  const empty = next === null && inHand.length === 0 && closed.length === 0

  return (
    <div className="space-y-5">
      <Group heading={messages.alarms.nextUp} hint={messages.alarms.nextUpHint}>
        {next ? (
          <NextUpCard
            key={next.id}
            alarm={next}
            label={labels.get(next.id) ?? 0}
            zoneName={zoneName(next)}
            timeZone={site.timezone}
            atMs={atMs}
            highlighted={next.id === highlightedAlarmId}
            onHighlight={onHighlight}
            onShowOnMap={onShowOnMap}
            replayStartMs={replayStart(next, range)}
            replaying={next.id === replayingAlarmId}
            onReplay={onReplay}
            detecting={nextDetecting}
          />
        ) : (
          <p className="text-sm text-fg-muted">{messages.alarms.nothingToAck}</p>
        )}
      </Group>
      {waiting.length > 0 && (
        <Group heading={messages.alarms.waiting(waiting.length)}>
          <ul className="space-y-1.5">{waiting.map((alarm) => row(alarm, "waiting"))}</ul>
        </Group>
      )}
      {empty ? (
        <p className="text-sm text-fg-muted">{messages.alarms.none}</p>
      ) : (
        <Group heading={messages.alarms.inHand(inHand.length)}>
          {inHand.length > 0 ? (
            <ul className="space-y-1.5">{inHand.map((alarm) => row(alarm, "inHand"))}</ul>
          ) : (
            <p className="text-sm text-fg-muted">{messages.alarms.inHandEmpty}</p>
          )}
        </Group>
      )}
      {closed.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-lg border border-line px-3 py-2 text-xs font-semibold tracking-[0.1em] text-fg-muted uppercase hover:bg-raised">
            {messages.alarms.closedGroup(closed.length)}
            <ChevronDown aria-hidden className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1.5 space-y-1.5">{closed.map((alarm) => row(alarm, "closed"))}</ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

function Group({ heading, hint, children }: { heading: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h2 className="text-xs font-semibold tracking-[0.1em] text-fg-muted uppercase">{heading}</h2>
        {hint && <span className="text-xs text-fg-muted/80">{hint}</span>}
      </div>
      {children}
    </section>
  )
}
