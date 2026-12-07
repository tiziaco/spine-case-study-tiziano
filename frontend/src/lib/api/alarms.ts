import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { HISTORY_WINDOW_MS, roundToSecond } from "@/lib/time"

import { apiFetch, retryLive } from "./fetcher"
import type { TimelineRange } from "./picture"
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

// How an alarmed object is drawn on the map: inside its zone, unacknowledged or acknowledged; or out of the zone it
// left, while its alarm is still unacknowledged.
export type AlarmLook = "unacknowledged" | "acknowledged" | "left"

// The alarm an object is marked with, and how it looks.
export type AlarmMark = { alarm: Alarm; look: AlarmLook }

// Alarm id → its number, shown on the row, the map pin and the timeline span.
export type AlarmLabels = ReadonlyMap<string, number>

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

// The same rule as GET /api/alarms: a closed, acknowledged alarm leaves the list 15 minutes of picture clock
// after it closed. Applied here too as the clock moves, because no event announces it.
// With no picture clock yet, keep what the server sent: it filtered on its own clock.
export function visibleAlarms(alarms: Alarm[], atMs: number | null): Alarm[] {
  if (atMs === null) return alarms
  return alarms.filter((a) => a.ack === null || a.closed_at_ms === null || atMs - a.closed_at_ms <= HISTORY_WINDOW_MS)
}

// Numbers the alarms it has not seen yet, after the highest number so far, in opened order (ties by id). A number
// is never reused or changed, also once its alarm has left the list. Returns `prev` itself when every alarm already
// has one, so a refetch of the same list changes nothing.
export function assignLabels(prev: AlarmLabels, alarms: Alarm[]): AlarmLabels {
  const unseen = alarms.filter((a) => !prev.has(a.id))
  if (unseen.length === 0) return prev
  let last = Math.max(0, ...prev.values())
  const next = new Map(prev)
  for (const a of unseen.toSorted((x, y) => x.opened_at_ms - y.opened_at_ms || x.id.localeCompare(y.id))) {
    next.set(a.id, ++last)
  }
  return next
}

// The numbers for this browser session: kept in state, extended during render when new alarms arrive (React's
// "adjust state while rendering" pattern: no effect, so a new alarm is numbered in the same render it appears).
export function useAlarmLabels(alarms: Alarm[] | undefined): AlarmLabels {
  const [labels, setLabels] = useState<AlarmLabels>(() => new Map())
  const next = assignLabels(labels, alarms ?? [])
  if (next !== labels) setLabels(next)
  return next
}

export type QueueGroups = {
  next: Alarm | null // the oldest unacknowledged alarm, open or closed: the one to act on
  waiting: Alarm[] // the other unacknowledged ones, oldest first
  inHand: Alarm[] // acknowledged and still open, oldest first
  closed: Alarm[] // acknowledged and closed, newest closed first
}

// The alarm panel's work queue, over the alarms still listed at `atMs` (visibleAlarms).
export function queueGroups(alarms: Alarm[], atMs: number | null): QueueGroups {
  const byOpened = visibleAlarms(alarms, atMs).toSorted((a, b) => a.opened_at_ms - b.opened_at_ms)
  const [next = null, ...waiting] = byOpened.filter((a) => a.ack === null)
  return {
    next,
    waiting,
    inHand: byOpened.filter((a) => a.ack !== null && a.closed_at_ms === null),
    closed: byOpened
      .filter((a) => a.ack !== null && a.closed_at_ms !== null)
      .sort((a, b) => (b.closed_at_ms ?? 0) - (a.closed_at_ms ?? 0)),
  }
}

// Which look wins when an object has several alarms: the one that needs acting on first.
const LOOK_RANK: Record<AlarmLook, number> = { unacknowledged: 0, left: 1, acknowledged: 2 }

// Object id → the alarm it is marked with and how to draw it. Live (`atMs` null): from open alarms, and from alarms
// closed as "left" and not acknowledged (the operator still has to find the object). At T: as of T, from the alarm's
// opened time until its closed time (the first second outside the zone), acknowledged from the ack's picture time
// on; after a "left" close, until the ack's picture time. An object with several takes an unacknowledged one inside
// its zone if any, then one that left, then the oldest opened.
export function alarmedObjects(alarms: Alarm[], atMs: number | null): Map<string, AlarmMark> {
  const marks = new Map<string, AlarmMark>()
  for (const a of alarms) {
    const look = lookAt(a, atMs)
    if (look === null) continue
    const held = marks.get(a.object_id)
    const wins =
      !held ||
      LOOK_RANK[look] < LOOK_RANK[held.look] ||
      (look === held.look && a.opened_at_ms < held.alarm.opened_at_ms)
    if (wins) marks.set(a.object_id, { alarm: a, look })
  }
  return marks
}

// How the alarm marks its object at `atMs` (null: live), or null when it does not.
function lookAt(a: Alarm, atMs: number | null): AlarmLook | null {
  const now = atMs ?? Infinity
  if (a.opened_at_ms > now) return null
  const acked = a.ack !== null && a.ack.acked_at_ms <= now
  if (a.closed_at_ms === null || a.closed_at_ms > now) return acked ? "acknowledged" : "unacknowledged"
  return a.close_reason === "left" && !acked ? "left" : null
}

// An alarm on the timeline: from its opened time to its closed time (or the right end while open), in one of
// three lanes.
export type AlarmSpan = { alarmId: string; label: number; startMs: number; endMs: number; open: boolean; lane: 0 | 1 | 2 }

// The numbered alarms that overlap the range, clipped to it. Lanes: each span takes the first lane whose last span
// has ended; with none free it shares the third, so the bar never grows.
export function alarmSpans(alarms: Alarm[], range: TimelineRange, labels: AlarmLabels): AlarmSpan[] {
  const spans = alarms
    .filter((a) => labels.has(a.id) && a.opened_at_ms <= range.toMs && (a.closed_at_ms ?? range.toMs) > range.fromMs)
    .map((a) => ({
      alarmId: a.id,
      label: labels.get(a.id)!,
      startMs: Math.max(a.opened_at_ms, range.fromMs),
      endMs: Math.min(a.closed_at_ms ?? range.toMs, range.toMs),
      open: a.closed_at_ms === null,
      lane: 0 as AlarmSpan["lane"],
    }))
    .sort((a, b) => a.startMs - b.startMs || a.label - b.label)
  const ends = [-Infinity, -Infinity, -Infinity]
  for (const span of spans) {
    const free = ends.findIndex((end) => end <= span.startMs)
    span.lane = (free === -1 ? 2 : free) as AlarmSpan["lane"]
    ends[span.lane] = Math.max(ends[span.lane], span.endMs)
  }
  return spans
}

// Opened - 3 s shows the approach: the alarm appears ~2 s after the object enters the zone.
export const REPLAY_LEAD_MS = 3000

// Null before the left end (no saved picture to start from); else 3 s before the open, clamped and rounded to a save.
export function replayStart(alarm: Alarm, range: TimelineRange | null): number | null {
  if (!range || alarm.opened_at_ms < range.fromMs) return null
  return roundToSecond(Math.max(alarm.opened_at_ms - REPLAY_LEAD_MS, range.fromMs))
}
