import { useQuery } from "@tanstack/react-query"

import { apiFetch } from "./fetcher"

// Mirrors app/schemas/health.py (HealthOut) field for field.
export type PipelineCounters = {
  lines: number
  unparseable: number
  statuses: number
  detections: number
  invalid: number
  off_site: number
  ts_seconds: number
  swapped: number
  duplicates: number
  superseded: number
  out_of_order: number
  future_ts: number
  no_clock: number
  unknown_sensor: number
  expired: number
  alarm_changes_rejected: number // alarm changes the database refused for good: dropped (runtime/ticker.py)
}

export type Health = {
  status: "ok"
  sse_clients: number
  stream: { connected: boolean; connections: number } // the backend's sensor feed, not this page's SSE
  picture_at_ms: number | null // the picture clock itself, not the snapshot's whole-second at_ms
  counters: PipelineCounters
}

export const healthKeys = {
  all: ["health"] as const,
}

export function useHealth() {
  return useQuery({
    queryKey: healthKeys.all,
    queryFn: () => apiFetch<Health>("/api/health"),
    meta: { silentError: true }, // shown in the header, not as a toast
  })
}
