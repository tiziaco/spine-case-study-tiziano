import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { type Alarm, useAcknowledgeAlarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"

type AlarmRowProps = {
  alarm: Alarm
  zoneName: string
  timeZone: string
  atMs: number | null // the live picture clock
  operator: string | null
}

export function AlarmRow({ alarm, zoneName, timeZone, atMs, operator }: AlarmRowProps) {
  const { mutate, isPending } = useAcknowledgeAlarm()
  const time = (ms: number) => formatSiteTime(ms, timeZone)
  // A closed alarm's duration stops at its close; an open one's runs with the picture clock.
  const untilMs = alarm.closed_at_ms ?? atMs ?? alarm.last_seen_at_ms
  const acknowledge = () => {
    if (!operator) return
    mutate({ alarmId: alarm.id, operator }, { onSuccess: () => toast.success(messages.alarms.acknowledged) })
  }

  return (
    <li className="space-y-1 border-b py-3 text-sm last:border-b-0">
      <div className="flex items-center gap-2">
        {alarm.closed_at_ms === null ? (
          <Badge variant="destructive">{messages.alarms.open}</Badge>
        ) : (
          <Badge variant="outline">{messages.alarms.closed}</Badge>
        )}
        <span className="font-medium">{messages.alarms.heading(alarm.object_class, zoneName)}</span>
        {alarm.ack === null && (
          <Button size="sm" className="ml-auto" disabled={!operator || isPending} onClick={acknowledge}>
            {messages.alarms.acknowledge}
          </Button>
        )}
      </div>
      <p>{messages.alarms.since(time(alarm.opened_at_ms), formatDuration(alarm.opened_at_ms, untilMs))}</p>
      {alarm.closed_at_ms !== null && alarm.close_reason !== null && (
        <p>{messages.alarms.closedAt(alarm.close_reason, time(alarm.closed_at_ms))}</p>
      )}
      <p className="text-muted-foreground">{messages.alarms.where(alarm.lat, alarm.lon, alarm.sensors)}</p>
      {alarm.ack && (
        <p className="text-muted-foreground">
          {messages.alarms.acknowledgedBy(alarm.ack.operator, time(alarm.ack.acked_at_ms))}
        </p>
      )}
    </li>
  )
}
