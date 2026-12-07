import { messages } from "@/lib/messages"
import { cn } from "@/lib/utils"

type SeenByChipsProps = {
  sensors: string[] // everyone who has seen the object
  detecting: readonly string[] | null // who sees it now; null in review: no "now" to compare with
}

// The sensors that saw the alarmed object, in id order so the list does not shuffle. Filled: detecting it now; outline:
// saw it earlier. Display only; neutral colours, because a sensor that lost the object is not a fault. The alarm's
// sensors are those of the stay (DECISIONS.md): after the object leaves the zone, a sensor that picks it up gets a map
// line (who sees it now) but no chip.
export function SeenByChips({ sensors, detecting }: SeenByChipsProps) {
  return (
    <div className="space-y-1.5">
      {/* The list below carries the name; the caption is not read twice. */}
      <p aria-hidden className="text-xs text-fg-muted">
        {messages.alarms.seenByCaption}
      </p>
      <ul aria-label={messages.alarms.seenByCaption} className="flex flex-wrap gap-1.5">
        {[...sensors].sort().map((id) => {
          const now = detecting?.includes(id)
          return (
            <li
              key={id}
              data-detecting={detecting === null ? undefined : now === true}
              aria-label={detecting === null ? id : messages.alarms.sensorChip(id, now === true)}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 font-mono text-xs",
                now ? "border-transparent bg-line text-fg" : "border-line text-fg-muted",
              )}
            >
              {now && <span aria-hidden className="size-1.5 rounded-full bg-fg" />}
              {id}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
