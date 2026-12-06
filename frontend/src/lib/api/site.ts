import { useQuery } from "@tanstack/react-query"

import { apiFetch, retryLive } from "./fetcher"

// Mirrors app/schemas/site.py field for field.
export const OBJECT_CLASSES = ["drone", "person", "vehicle", "bird", "unknown"] as const
export type ObjectClass = (typeof OBJECT_CLASSES)[number]

export type Position = [lon: number, lat: number] // GeoJSON order

// A GeoJSON Polygon: the first ring is the outline, any further ring is a hole.
export type PolygonGeometry = { type: "Polygon"; coordinates: Position[][] }

export type Zone = {
  id: string
  name: string
  alarm_classes: ObjectClass[]
  buffer_m: number
  geometry: PolygonGeometry
  buffer_geometry: PolygonGeometry | null // zone plus buffer, computed by the backend
}

export type SensorKind = "camera" | "rf"
export type Sensor = { id: string; kind: SensorKind; name: string; lat: number; lon: number }

export type Site = {
  timezone: string // IANA, e.g. "Europe/Berlin"
  zones: Zone[]
  sensors: Sensor[]
}

export const siteKeys = {
  all: ["site"] as const,
}

// Static: loaded once. staleTime is Infinity from the client defaults, so it is never refetched.
// Retries until it loads, like the live reads: the event stream opens only once the site has loaded, so a read
// that gave up would leave the screen without a map, and without a stream, until a manual reload.
export function useSite() {
  return useQuery({
    queryKey: siteKeys.all,
    queryFn: () => apiFetch<Site>("/api/site"),
    retry: retryLive,
  })
}
