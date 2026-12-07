import { Badge } from "@/components/ui/badge"
import type { Alarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

// inside and left: the map pin's looks (solid red, dashed red). ended: lost or interrupted, no pin: grey.
type StatusLook = "inside" | "left" | "ended"

const DOT: Record<StatusLook, string> = {
  inside: "bg-alarm",
  left: "border-[1.5px] border-dashed border-alarm",
  ended: "border-[1.5px] border-fg-muted",
}

// Where the Next up alarm's object is now, or how its alarm ended. `atMs`: the live picture clock, for "ago".
export function StatusPill({ alarm, timeZone, atMs }: { alarm: Alarm; timeZone: string; atMs: number | null }) {
  const { status } = messages.alarms
  let look: StatusLook = "inside"
  let text: string = status.inside
  if (alarm.closed_at_ms !== null) {
    const closedAt = alarm.closed_at_ms
    const time = formatSiteTime(closedAt, timeZone)
    if (alarm.close_reason === "left") {
      look = "left"
      text = atMs === null ? status.leftAt(time) : status.left(formatDuration(closedAt, atMs))
    } else {
      look = "ended"
      text = alarm.close_reason === "lost" ? status.lost(time) : status.interrupted(time)
    }
  }
  return (
    <Badge
      variant="outline"
      data-look={look}
      className={cn("h-7 gap-2 rounded-full border-line px-3 text-sm", look === "ended" ? "text-fg-muted" : "text-fg")}
    >
      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", DOT[look])} />
      {text}
    </Badge>
  )
}
