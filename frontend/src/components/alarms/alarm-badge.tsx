import type { Alarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { cn } from "@/lib/utils"

export type BadgeTone = "unacknowledged" | "acknowledged" | "closed"

// Solid red until acknowledged; a red outline while acknowledged and open; grey once acknowledged and closed.
export function badgeTone(alarm: Alarm): BadgeTone {
  return alarm.ack === null ? "unacknowledged" : alarm.closed_at_ms === null ? "acknowledged" : "closed"
}

// The alarm's number in a disc: the same number as its map pin and its timeline span.
export function AlarmBadge({ label, tone, size }: { label: number; tone: BadgeTone; size: "lg" | "sm" }) {
  return (
    <span
      role="img"
      aria-label={messages.alarms.label(label)}
      className={cn(
        "grid shrink-0 place-items-center rounded-full border-2 font-mono font-semibold tabular-nums",
        size === "lg" ? "size-9 text-base" : "size-6 text-xs",
        tone === "unacknowledged" && "border-alarm bg-alarm text-on-alarm",
        tone === "acknowledged" && "border-alarm text-alarm-text",
        tone === "closed" && "border-line text-fg-muted",
      )}
    >
      {label}
    </span>
  )
}
