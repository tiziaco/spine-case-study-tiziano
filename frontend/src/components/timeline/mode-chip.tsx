import { messages } from "@/lib/messages"
import { formatSiteTime } from "@/lib/time"
import { cn } from "@/lib/utils"

type ModeChipProps = {
  liveAtMs: number | null // the live picture clock
  reviewAtMs: number | null // T; null = live
  timeZone: string | null // null until the site has loaded
}

// What the map shows: LIVE and the live picture clock (green), or REVIEW and T (blue).
export function ModeChip({ liveAtMs, reviewAtMs, timeZone }: ModeChipProps) {
  const review = reviewAtMs !== null
  const atMs = review ? reviewAtMs : liveAtMs
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-2 rounded-full px-3 text-xs",
        review ? "bg-review/15 text-review" : "bg-ok/15 text-ok",
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", review ? "bg-review" : "bg-ok")} />
      <span className="font-semibold tracking-[0.1em] uppercase">{review ? messages.mode.review : messages.mode.live}</span>
      {atMs !== null && timeZone !== null && (
        <span className="font-mono font-medium tabular-nums">{formatSiteTime(atMs, timeZone)}</span>
      )}
    </span>
  )
}
