import type { SensorHealth } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

type SensorFaultsProps = {
  faults: SensorHealth[] // the sensors that are not ok, in the order to show
  atMs: number | null // the live picture clock
  timeZone: string
  review: boolean
}

// The sensors that are booting or silent, always from the live picture. Both times are on the picture clock: since
// when, and how long until the live picture. A sensor fault has no acknowledgement: the row goes when it is ok.
export function SensorFaults({ faults, atMs, timeZone, review }: SensorFaultsProps) {
  if (faults.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 font-heading font-semibold">{review ? messages.sensors.titleLive : messages.sensors.title}</h2>
      <ul>
        {faults.map(({ sensor, state, since_ms }) => (
          <li key={sensor} className="space-y-1 py-1 text-sm">
            <div className="flex items-center gap-2">
              {/* The map marker's look, in neutral greys: red is for alarms, amber for zones and review. */}
              <span
                aria-hidden
                className={cn(
                  "size-2.5 rounded-full border-2 border-zinc-500",
                  state === "booting" ? "bg-white" : "border-dashed bg-zinc-300",
                )}
              />
              <span className="font-medium">{messages.sensors.heading(sensor, state)}</span>
            </div>
            <p>
              {messages.sensors.since(formatSiteTime(since_ms, timeZone), formatDuration(since_ms, atMs ?? since_ms))}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
