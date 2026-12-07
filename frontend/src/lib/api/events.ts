import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { type Alarm, alarmKeys, upsertAlarm } from "./alarms"
import { type Picture, pictureKeys } from "./picture"

// One variant per SSE event the backend sends (app/runtime/ticker.py). Sensor states arrive in `tracks`: there is
// no `sensor` event.
export type ServerEvent =
  | { type: "tracks"; data: Picture } // 1 Hz
  | { type: "alarm"; data: Alarm } // opened, updated, closed, acknowledged

export type ConnectionStatus = "connecting" | "live" | "reconnecting"

// After a server error EventSource gives up for good (readyState CLOSED): open a new one after this delay.
const REOPEN_AFTER_MS = 3_000

// Pure and unit-tested: writes one event into the query cache that the hooks read.
export function applyEvent(queryClient: QueryClient, event: ServerEvent) {
  switch (event.type) {
    case "tracks":
      // Not loaded yet: the snapshot read after connecting brings the picture.
      return queryClient.setQueryData(pictureKeys.live, (prev?: Picture) => prev && { ...prev, ...event.data })
    case "alarm":
      // Not loaded yet: the list read after connecting brings the alarm.
      return queryClient.setQueryData(alarmKeys.list, (prev?: Alarm[]) => upsertAlarm(prev, event.data))
  }
}

// Called once, in operator-screen.tsx. Opens /api/events when `enabled` (the site has loaded), writes events
// into the cache, and re-reads the snapshot and the alarms on every (re)connect: subscribed first, then read, so
// a reconnect always ends with a fresh picture and list. The saved pictures already read are re-read too: a
// restarted backend, or a feed that started over, saves the same seconds again with other objects.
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
    let lastClockMs: number | null = null // the last picture clock seen: a picture with no clock does not reset it

    const open = () => {
      source = new EventSource("/api/events")
      source.onopen = () => {
        setStatus("live")
        setFreshAt(Date.now())
        queryClient.invalidateQueries({ queryKey: pictureKeys.all }) // live, and the saved ones read so far
        queryClient.invalidateQueries({ queryKey: alarmKeys.all })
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
        // The clock went back: the backend's sensor feed started over (a restarted replay plays the same seconds
        // again) and dropped its saved pictures. The ones read here are the earlier run's.
        if (data.at_ms !== null) {
          if (lastClockMs !== null && data.at_ms < lastClockMs) {
            queryClient.invalidateQueries({ queryKey: pictureKeys.saved })
          }
          lastClockMs = data.at_ms
        }
        // "Changed", not "greater": the backend restarts its clock when its sensor feed reconnects.
        if (data.at_ms !== lastAtMs) {
          lastAtMs = data.at_ms
          setFreshAt(Date.now())
        }
      })
      source.addEventListener("alarm", (e) => {
        applyEvent(queryClient, { type: "alarm", data: JSON.parse((e as MessageEvent<string>).data) as Alarm })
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
