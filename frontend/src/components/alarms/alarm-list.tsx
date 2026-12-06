import { Skeleton } from "@/components/ui/skeleton"
import { type Alarm, sortAlarms, visibleAlarms } from "@/lib/api/alarms"
import type { Site } from "@/lib/api/site"
import { messages } from "@/lib/messages"

import { AlarmRow } from "./alarm-row"

type AlarmListProps = {
  alarms: Alarm[] | undefined
  site: Site | undefined // zone names and the timezone
  atMs: number | null // the live picture clock: durations, and the 15-minute filter
  operator: string | null
}

// The data comes from the screen, which also gives it to the map: one owner for the alarm list.
export function AlarmList({ alarms, site, atMs, operator }: AlarmListProps) {
  if (!alarms || !site) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
    )
  }
  const shown = sortAlarms(visibleAlarms(alarms, atMs))
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">{messages.alarms.none}</p>
  return (
    <ul>
      {shown.map((alarm) => (
        <AlarmRow
          key={alarm.id}
          alarm={alarm}
          // A zone missing from the site (the file changed since the alarm was stored) shows its id.
          zoneName={site.zones.find((zone) => zone.id === alarm.zone_id)?.name ?? alarm.zone_id}
          timeZone={site.timezone}
          atMs={atMs}
          operator={operator}
        />
      ))}
    </ul>
  )
}
