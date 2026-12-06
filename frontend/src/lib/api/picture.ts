import { useQuery } from "@tanstack/react-query"

import { apiFetch, retryLive } from "./fetcher"
import type { ObjectClass } from "./site"

// Mirrors app/schemas/picture.py field for field.
export type PictureObject = {
  id: string
  object_class: ObjectClass
  lat: number
  lon: number
  sensors: string[] // contributing sensors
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
  sensors: SensorHealth[] // empty until sensor states are built
}

export const pictureKeys = {
  all: ["picture"] as const,
  live: ["picture", "live"] as const,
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
