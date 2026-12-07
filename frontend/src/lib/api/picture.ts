import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { HISTORY_WINDOW_MS } from "@/lib/time"

import type { Alarm } from "./alarms"
import { apiFetch, retryLive } from "./fetcher"
import type { ObjectClass } from "./site"

// Mirrors app/schemas/picture.py field for field.
export type PictureObject = {
  id: string
  object_class: ObjectClass
  lat: number
  lon: number
  sensors: string[] // contributing sensors
  fresh_sensors: string[] // sensors with a track on it updated in the last 3 s (fusion_fresh_s)
  last_seen_ms: number // picture-clock time of its latest detection; never after at_ms
}

export type SensorHealth = {
  sensor: string
  state: "ok" | "booting" | "silent"
  since_ms: number // picture clock: when the sensor entered this state
}

export type Picture = {
  at_ms: number | null // the whole second of the picture clock this picture was built on; null when there is none
  oldest_at_ms: number | null // the oldest saved picture: the left end of the timeline; null when none is saved
  objects: PictureObject[]
  sensors: SensorHealth[] // one per sensor of the site; empty when there is no picture
}

export const pictureKeys = {
  all: ["picture"] as const,
  live: ["picture", "live"] as const,
  saved: ["picture", "at"] as const, // every saved picture read so far
  at: (atMs: number | null) => ["picture", "at", atMs] as const,
}

// The live picture: read once the event stream is open (`enabled`), re-read on every reconnect by
// useEventStream, and kept current by `tracks` events in between. See "Connection flow" in architecture.md.
export function usePicture({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: pictureKeys.live,
    queryFn: () => apiFetch<Picture>("/api/snapshot"),
    enabled,
    retry: retryLive, // until it loads: tracks events are dropped while there is no picture
    meta: { silentError: true }, // live data: the connection banner owns failures
  })
}

// The saved picture at T. Final once read: a saved picture is never rewritten, and `staleTime: Infinity` keeps it.
// One exception, handled by useEventStream: a backend restart or a feed that started over fills the same seconds
// again, so the ones held here are read again.
// Scrubbing keeps the last frame on screen until the next arrives. A failed read is silent: the review bar names it.
export function useSnapshot(atMs: number | null) {
  return useQuery({
    queryKey: pictureKeys.at(atMs),
    queryFn: () => apiFetch<Picture>(`/api/snapshot?at=${atMs}`),
    enabled: atMs !== null,
    placeholderData: keepPreviousData,
    meta: { silentError: true },
  })
}

// Every sensor, for the sensors popover: the ones that are not ok first, oldest first, then by id; then the ok ones
// by id. A new array: the picture in the cache is never reordered.
export function sensorRows(picture: Picture | undefined): SensorHealth[] {
  if (!picture) return []
  const rank = (health: SensorHealth) => (health.state === "ok" ? 1 : 0)
  return picture.sensors.toSorted(
    (a, b) =>
      rank(a) - rank(b) || (rank(a) === 0 ? a.since_ms - b.since_ms : 0) || a.sensor.localeCompare(b.sensor),
  )
}

export type TimelineRange = { fromMs: number; toMs: number }

// From the oldest saved picture, at most 15 minutes back, to the live picture. The `max`: after a feed gap the
// saves reach back further than 15 minutes of clock. Null while there is nothing to scrub over: no clock, nothing
// saved, a single save, or a clock behind the saves (the first seconds after a feed reconnect, when its first lines
// are late; a feed that started over drops its saves).
export function timelineRange(live: Picture | undefined): TimelineRange | null {
  if (!live || live.at_ms === null || live.oldest_at_ms === null) return null
  const fromMs = Math.max(live.oldest_at_ms, live.at_ms - HISTORY_WINDOW_MS)
  return fromMs < live.at_ms ? { fromMs, toMs: live.at_ms } : null
}

// The alarm's object in this picture, the one the map focuses; null when either is absent.
export function objectOf(alarm: Alarm | null | undefined, picture: Picture | undefined): PictureObject | null {
  if (!alarm || !picture) return null
  return picture.objects.find((o) => o.id === alarm.object_id) ?? null
}
