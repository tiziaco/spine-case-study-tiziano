import { useEffect, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import type { ConnectionStatus } from "@/lib/api/events"
import { messages } from "@/lib/messages"

// How long the picture clock may stand still before the picture counts as stale. The backend builds one picture
// per second of the picture clock, so `at_ms` moves once a second while data flows (the longest wait between two
// pictures in the recording is 1.3 s). Plus a 1 s tick, a 1 s re-check and room for a short stall: 5 s.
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
