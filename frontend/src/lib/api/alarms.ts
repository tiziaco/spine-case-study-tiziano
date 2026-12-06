import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { HISTORY_WINDOW_MS } from "@/lib/time"

import { apiFetch, retryLive } from "./fetcher"
import type { ObjectClass } from "./site"

// Mirrors app/schemas/alarm.py field for field.
export type Ack = {
  operator: string
  acked_at: string // wall clock, ISO 8601 UTC: the audit record
  acked_at_ms: number // picture clock
}

export type CloseReason = "left" | "lost" | "interrupted"

export type Alarm = {
  id: string
  zone_id: string
  object_id: string
  object_class: ObjectClass
  opened_at_ms: number
  last_seen_at_ms: number
  closed_at_ms: number | null
  close_reason: CloseReason | null // null while open
  sensors: string[] // every sensor that saw the object during the stay
  lat: number
  lon: number
  ack: Ack | null
}

// How an object with an open alarm is drawn on the map.
export type AlarmLook = "unacknowledged" | "acknowledged"

export const alarmKeys = {
  all: ["alarms"] as const,
  list: ["alarms", "list"] as const,
}

// Read once the event stream is open (`enabled`), re-read on every reconnect by useEventStream, and kept current
// by `alarm` events in between, like the live picture.
export function useAlarms({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: alarmKeys.list,
    queryFn: () => apiFetch<Alarm[]>("/api/alarms"),
    enabled,
    retry: retryLive, // until it loads: alarm events are dropped while the list is empty
    meta: { silentError: true }, // live data: the connection banner owns failures
  })
}

export function useAcknowledgeAlarm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ alarmId, operator }: { alarmId: string; operator: string }) =>
      apiFetch<Alarm>(`/api/alarms/${alarmId}/ack`, {
        method: "POST",
        body: JSON.stringify({ operator }),
      }),
    onSuccess: (alarm) => queryClient.setQueryData(alarmKeys.list, (prev?: Alarm[]) => upsertAlarm(prev, alarm)),
  })
}

// Pure, shared with the SSE handler, unit-tested. The ack response and `alarm` events can arrive out of order.
// An ack is never removed (the first one wins), so a copy without one is older: keep the ack we have. Anything
// else stale is put right by the ticker's next event (see "Known gap" in architecture.md).
export function upsertAlarm(list: Alarm[] | undefined, alarm: Alarm): Alarm[] | undefined {
  if (!list) return list // not loaded yet: the first fetch brings it
  const i = list.findIndex((a) => a.id === alarm.id)
  return i === -1 ? [...list, alarm] : list.with(i, { ...alarm, ack: alarm.ack ?? list[i].ack })
}

// Three groups, each oldest first: unacknowledged (open or closed), acknowledged and open, closed and acknowledged.
export function sortAlarms(alarms: Alarm[]): Alarm[] {
  const group = (a: Alarm) => (a.ack === null ? 0 : a.closed_at_ms === null ? 1 : 2)
  return alarms.toSorted((a, b) => group(a) - group(b) || a.opened_at_ms - b.opened_at_ms)
}

// The same rule as GET /api/alarms: a closed, acknowledged alarm leaves the list 15 minutes of picture clock
// after it closed. Applied here too as the clock moves, because no event announces it.
// With no picture clock yet, keep what the server sent: it filtered on its own clock.
export function visibleAlarms(alarms: Alarm[], atMs: number | null): Alarm[] {
  if (atMs === null) return alarms
  return alarms.filter((a) => a.ack === null || a.closed_at_ms === null || atMs - a.closed_at_ms <= HISTORY_WINDOW_MS)
}

// Object id → how to draw it. Live (`atMs` null): from open alarms. At T: as of T, from the alarm's opened time
// until its closed time (the first second outside the zone), acknowledged from the ack's picture time on.
// An object with several takes "unacknowledged" if any is.
export function alarmedObjects(alarms: Alarm[], atMs: number | null): Map<string, AlarmLook> {
  const looks = new Map<string, AlarmLook>()
  for (const a of alarms) {
    const counts =
      atMs === null
        ? a.closed_at_ms === null
        : a.opened_at_ms <= atMs && (a.closed_at_ms === null || a.closed_at_ms > atMs)
    if (!counts) continue
    const acked = a.ack !== null && (atMs === null || a.ack.acked_at_ms <= atMs)
    if (!acked) looks.set(a.object_id, "unacknowledged")
    else if (!looks.has(a.object_id)) looks.set(a.object_id, "acknowledged")
  }
  return looks
}
