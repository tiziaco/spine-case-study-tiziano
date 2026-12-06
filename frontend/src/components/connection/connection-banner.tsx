import { useEffect, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import type { ConnectionStatus } from "@/lib/api/events"
import { messages } from "@/lib/messages"

// How long the picture clock may stand still before the picture counts as stale. It follows the latest sensor
// time, which the 2 s heartbeats often carry (detections arrive 0.3–5.5 s late), so in the recording it
// stands still for up to 2.0 s while data flows normally. Plus a 1 s tick and a 1 s re-check: 5 s, not 3.
const STALE_AFTER_MS = 5_000

// For an operator, a frozen map that looks live is the worst failure: this stays up until the picture moves
// again, never a toast that goes away. Wall clock on purpose: it measures whether data is arriving now.
export function ConnectionBanner({ status, freshAt }: { status: ConnectionStatus; freshAt: number | null }) {
  const now = useNow(1_000)
  const text =
    status === "reconnecting"
      ? messages.connection.reconnecting
      : status === "live" && freshAt !== null && now - freshAt > STALE_AFTER_MS
        ? messages.connection.stale(Math.floor((now - freshAt) / 1000))
        : null
  if (text === null) return null
  return (
    <Alert variant="destructive" className="border-destructive/50 shadow-md">
      <AlertDescription>{text}</AlertDescription>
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
