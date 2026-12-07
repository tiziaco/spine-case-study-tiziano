import { TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import type { ConnectionStatus } from "@/lib/api/events"
import { messages } from "@/lib/messages"

// How long the picture clock may stand still before the picture counts as stale. The backend builds one picture
// per second of the picture clock, so `at_ms` moves once a second while data flows (the longest wait between two
// pictures in the recording is 1.3 s). Plus a 1 s tick, a 1 s re-check and room for a short stall: 5 s.
const STALE_AFTER_MS = 5_000

// Whether the live side is out of date, and what to say. The screen calls it once and gives the result to the
// banner and to the sensor block, so the two can never disagree. Wall clock on purpose: it measures whether data
// is arriving now. `siteRetrying`: the site read has failed and is retrying. The stream opens only after it, so
// without this the map area would show a placeholder and nothing would say why. A read that failed for good is not
// retrying: the banner would promise a map that never comes, and the map area already says it could not be loaded.
export function useConnectionProblem(
  status: ConnectionStatus,
  freshAt: number | null,
  siteRetrying: boolean,
): string | null {
  const now = useNow(1_000)
  return status === "reconnecting"
    ? messages.connection.reconnecting
    : status === "connecting" && siteRetrying
      ? messages.connection.unreachable
      : status === "live" && freshAt !== null && now - freshAt > STALE_AFTER_MS
        ? messages.connection.stale(Math.floor((now - freshAt) / 1000))
        : null
}

// For an operator, a frozen map that looks live is the worst failure: this stays up until the picture moves
// again, never a toast that goes away.
export function ConnectionBanner({ problem }: { problem: string | null }) {
  if (problem === null) return null
  return (
    // Amber: degraded. Red stays for alarms to act on.
    <Alert className="border-caution/60 bg-surface text-fg shadow-md">
      <TriangleAlert className="text-caution" />
      <AlertDescription className="text-fg">{problem}</AlertDescription>
    </Alert>
  )
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
