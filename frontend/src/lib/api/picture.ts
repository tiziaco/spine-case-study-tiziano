import { useQuery } from "@tanstack/react-query"

import { apiFetch } from "./fetcher"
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

export type Picture = {
  at_ms: number | null // the whole second of the picture clock this picture was built on; null before the first one
  objects: PictureObject[]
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
    meta: { silentError: true }, // live data: the connection banner owns failures
  })
}
