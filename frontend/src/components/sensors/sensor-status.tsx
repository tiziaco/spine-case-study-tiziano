import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { SensorHealth } from "@/lib/api/picture"
import { useHighlightWhileActive } from "@/lib/highlight"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

type SensorStatusProps = {
  rows: SensorHealth[] // every sensor of the live picture, in the order to list (sensorRows); [] with no picture
  atMs: number | null // the live picture clock
  timeZone: string | null // null until the site has loaded (then there are no rows either)
  stale: boolean // the connection banner shows: the states are out of date
  onHighlight: (sensorId: string | null) => void // a row is hovered or focused: mark the sensor on the map
}

// The sensors pill, always on the live picture. Grey while every sensor is ok, amber while one is booting or silent;
// it never names them. It opens a list of every sensor. Out of date while the connection is down: then grey, and the
// list says "last known". A sensor state has no acknowledgement: a row goes back to ok by itself.
export function SensorStatus({ rows, atMs, timeZone, stale, onHighlight }: SensorStatusProps) {
  const okCount = rows.filter((row) => row.state === "ok").length
  const degraded = !stale && okCount < rows.length
  const time = (ms: number) => (timeZone === null ? "" : formatSiteTime(ms, timeZone))
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            // The outline variant's hover, open and dark classes would grey the amber: each is overridden.
            className={cn(
              "rounded-full",
              degraded
                ? "border-caution/60 text-caution hover:text-caution aria-expanded:text-caution dark:border-caution/60"
                : "text-fg-muted",
            )}
          />
        }
      >
        {rows.length === 0 ? messages.sensors.pillUnknown : messages.sensors.pill(okCount, rows.length)}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 bg-raised">
        <p className="text-xs font-semibold tracking-[0.1em] text-fg-muted uppercase">
          {stale && atMs !== null ? messages.sensors.lastKnown(time(atMs)) : messages.sensors.title}
        </p>
        <ul className="space-y-0.5">
          {rows.map((row) => (
            <SensorRow key={row.sensor} row={row} time={time} atMs={atMs} onHighlight={onHighlight} />
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

type SensorRowProps = {
  row: SensorHealth
  time: (ms: number) => string
  atMs: number | null
  onHighlight: (sensorId: string | null) => void
}

// One sensor. Hovered or focused, it marks the sensor on the map, and clears that when the list closes under it.
function SensorRow({ row: { sensor, state, since_ms }, time, atMs, onHighlight }: SensorRowProps) {
  const highlightHandlers = useHighlightWhileActive(sensor, onHighlight)
  return (
    <li
      data-sensor={sensor}
      tabIndex={0}
      className="flex items-center gap-2 rounded-md px-1.5 py-1 outline-none hover:bg-surface focus-visible:bg-surface"
      {...highlightHandlers}
    >
      {/* The map marker's look: amber outline while booting, amber and dashed while silent, grey when ok. */}
      <span
        aria-hidden
        className={cn(
          "size-[9px] shrink-0 rounded-full border-[1.5px]",
          state === "ok" ? "border-fg-muted" : "border-caution",
          state === "silent" && "border-dashed",
        )}
      />
      <span className={cn("font-mono", state === "ok" && "text-fg-muted")}>{sensor}</span>
      <span className={state === "ok" ? "text-fg-muted" : "text-caution"}>{messages.sensors.state[state]}</span>
      {state !== "ok" && (
        <span className="ml-auto font-mono text-xs text-fg-muted">
          {messages.sensors.since(time(since_ms), formatDuration(since_ms, atMs ?? since_ms))}
        </span>
      )}
    </li>
  )
}
