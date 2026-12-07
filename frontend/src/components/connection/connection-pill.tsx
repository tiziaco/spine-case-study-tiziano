import { Badge } from "@/components/ui/badge"
import type { ConnectionStatus } from "@/lib/api/events"
import { messages } from "@/lib/messages"
import { cn } from "@/lib/utils"

export type Connection = "connecting" | "connected" | "stale" | "unreachable"

// What the header says about this screen's link to the server. The event stream decides: it is the one sign that
// data reaches the screen, and it reconnects by itself. Before it is tried, a site read that keeps failing already
// means the server is unreachable (the stream opens only once the site has loaded).
// `stale`: connected, but no new picture for a while (the stale banner shows): the screen is not up to date.
export function connectionState(stream: ConnectionStatus, siteFailed: boolean, stale: boolean): Connection {
  if (stream === "live") return stale ? "stale" : "connected"
  if (stream === "reconnecting" || siteFailed) return "unreachable"
  return "connecting"
}

const DOT: Record<Connection, string> = {
  connecting: "border border-fg-muted",
  connected: "bg-ok",
  stale: "bg-caution",
  unreachable: "bg-caution", // the connection banner's amber: degraded
}

// A pill with a dot. Connected, a ring goes out from the dot each time `beatAt` changes (a new picture, about once a
// second), so the operator sees pictures arriving, not only an open connection. The key remounts the ring, which
// replays its one-shot animation. No ring under reduced motion: it rests invisible. The badge clips its content; the
// ring goes past its edge, so not this one.
export function ConnectionPill({ state, beatAt }: { state: Connection; beatAt: number | null }) {
  return (
    <Badge
      variant="outline"
      aria-live="polite"
      className={cn(
        "h-7 gap-1.5 overflow-visible rounded-full px-3",
        state === "unreachable" || state === "stale" ? "border-caution/60 text-caution" : "text-fg-muted",
      )}
    >
      <span className="relative flex size-2" aria-hidden>
        {state === "connected" && beatAt !== null && (
          <span key={beatAt} data-beat className="absolute inset-0 rounded-full bg-ok opacity-0 motion-safe:animate-beat" />
        )}
        <span className={cn("relative size-2 rounded-full", DOT[state])} />
      </span>
      {messages.status[state]}
    </Badge>
  )
}
