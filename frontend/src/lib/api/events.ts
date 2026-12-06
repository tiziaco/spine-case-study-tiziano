import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { type Picture, pictureKeys } from "./picture"

// One variant per SSE event the backend sends (app/runtime/ticker.py). `alarm` and `sensor` come later.
export type ServerEvent = { type: "tracks"; data: Picture } // 1 Hz

export type ConnectionStatus = "connecting" | "live" | "reconnecting"

// After a server error EventSource gives up for good (readyState CLOSED): open a new one after this delay.
const REOPEN_AFTER_MS = 3_000

// Pure and unit-tested: writes one event into the query cache that the hooks read.
export function applyEvent(queryClient: QueryClient, event: ServerEvent) {
  switch (event.type) {
    case "tracks":
      // Not loaded yet: the snapshot read after connecting brings the picture.
      return queryClient.setQueryData(pictureKeys.live, (prev?: Picture) => prev && { ...prev, ...event.data })
  }
}

// Called once, in operator-screen.tsx. Opens /api/events when `enabled` (the site has loaded), writes events
// into the cache, and re-reads the snapshot on every (re)connect: subscribed first, then read, so a
// reconnect always ends with a fresh picture.
export function useEventStream({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  // Wall time of the last sign the picture is current: the stream opening, or the picture clock moving.
  // The banner compares it with Date.now(): connected is not the same as up to date.
  const [freshAt, setFreshAt] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) return
    let source: EventSource
    let reopen: ReturnType<typeof setTimeout> | undefined
    let lastAtMs: number | null | undefined // undefined: no `tracks` event yet

    const open = () => {
      source = new EventSource("/api/events")
      source.onopen = () => {
        setStatus("live")
        setFreshAt(Date.now())
        queryClient.invalidateQueries({ queryKey: pictureKeys.live })
      }
      source.onerror = () => {
        setStatus("reconnecting")
        if (source.readyState === EventSource.CLOSED) {
          source.close()
          reopen = setTimeout(open, REOPEN_AFTER_MS)
        } // otherwise EventSource retries by itself
      }
      source.addEventListener("tracks", (e) => {
        const data = JSON.parse((e as MessageEvent<string>).data) as Picture
        applyEvent(queryClient, { type: "tracks", data })
        // "Changed", not "greater": the backend restarts its clock when its sensor feed reconnects.
        if (data.at_ms !== lastAtMs) {
          lastAtMs = data.at_ms
          setFreshAt(Date.now())
        }
      })
    }

    open()
    return () => {
      clearTimeout(reopen)
      source.close() // Strict Mode mounts effects twice in development: never leave two streams open
    }
  }, [enabled, queryClient])

  return { status, freshAt }
}
