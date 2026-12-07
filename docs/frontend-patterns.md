# Frontend patterns

A Next.js app (App Router) exported as static files and served by the FastAPI backend described in
[`backend-patterns.md`](backend-patterns.md). One operator screen: live map, alarm queue, timeline. One route,
no login screen. Adapted from the Genie Platform web app.

Stack: Next.js (static export), React 19, TypeScript, TanStack Query v5, Tailwind + shadcn on Base UI,
react-leaflet, sonner (toasts).

## Structure

```
frontend/
  next.config.ts               # output: "export"; in dev, rewrite /api → FastAPI
  public/                      # copied as-is to out/: favicon.ico
  src/
    app/                       # Next.js route files only, no components declared here
      layout.tsx               # html shell, global CSS, <Providers>
      page.tsx                 # the only route: renders <OperatorScreenLoader />
    components/
      providers.tsx            # "use client": ThemeProvider + QueryProvider + Toaster (app-wide, so not in a feature folder)
      screen/
        operator-screen-loader.tsx   # "use client": loads the operator screen in the browser only
        operator-screen-skeleton.tsx # shown in the exported HTML until the screen loads
        operator-screen.tsx          # the one screen: top bar, alarm queue | map, timeline bar, connection banner
        top-bar.tsx                  # title, mode / connection / sensors pills, theme menu, the operator
        operator-screen.test.tsx
      ui/                      # shadcn primitives (Base UI variant): slider, popover, dropdown-menu, tooltip, collapsible…
      map/                     # site-map.tsx, zone-layer.tsx, sensor-markers.tsx, object-markers.tsx,
                               # alarm-pin.tsx (a numbered alarm), map-focus.tsx (Show on map)
      alarms/                  # alarm-queue.tsx (the groups), next-up-card.tsx, queue-row.tsx, alarm-badge.tsx,
                               # object-pill.tsx, status-pill.tsx, use-acknowledge.ts (ack + toast)
      timeline/                # timeline-bar.tsx (the slider and alarm spans), review-bar.tsx (the blue bar in review),
                               # mode-chip.tsx (LIVE + clock, or REVIEW + T)
      connection/              # connection-banner.tsx (useConnectionProblem + the banner), connection-pill.tsx
      sensors/                 # sensor-status.tsx: the sensors pill and its popover
      theme/                   # theme-menu.tsx: Auto / Dark / Light
    lib/
      api/                     # the backend client, one module per backend resource
        fetcher.ts             # apiFetch + ApiError
        query-provider.tsx     # QueryClient + central error toasts
        site.ts                # zones, sensors, timezone (static); ObjectClass
        picture.ts             # live picture, saved picture at T, the timeline's range
        alarms.ts              # alarm list + acknowledge
        events.ts              # SSE: event types, cache updates, useEventStream
      messages.ts              # all user-facing copy, including error copy
      operator.ts              # the signed-in operator: a fixed demo user, and its initials
      highlight.ts             # Highlight: the alarm or sensor the operator points at (list, popover, map)
      time.ts                  # site-time formatting, durations
      map-style.ts             # Leaflet class names, widths and dashes; object and alarm-pin icons (no colours)
      object-glyph.ts          # each object class's glyph (SVG markup): the map markers and the object pills
      utils.ts                 # cn()
    styles/
      globals.css              # Tailwind entry, fonts, design tokens (light + dark), map CSS; imported in layout.tsx
```

Rules:

- `app/` holds Next.js route files only (`layout.tsx`, `page.tsx`). They compose components
  imported from `components/` and declare none of their own, not even small wrappers or providers.
- With a static export there are no route handlers, so the backend client lives in `lib/api/`, not in an `api/`
  folder that reads like Next.js routes.
- One `lib/api/<resource>.ts` per backend resource, and one `components/<feature>/` folder per feature.
- A resource's types live in its module, next to the hooks that return them. No shared `types/` folder: it would
  split each type from its keys and requests, and from the Pydantic schema it mirrors.
- Components call hooks from `lib/api/`, never `fetch`, `apiFetch` or `EventSource` directly.
- `components/ui/` holds generic primitives only, with no API calls and no domain logic.
- Files are kebab-case. A component file exports its component by name, not as a default export. The only
  default exports are `page.tsx` and `layout.tsx`, because Next.js requires them.
- **No geometry in the browser.** Buffers, holes and point-in-zone live in the backend; `/api/site` sends zones
  with buffers already applied. The frontend only draws.

## Static export

`next build` writes plain files to `out/`; FastAPI serves them. No Node server runs on site, so nothing in this
app may depend on one.

```ts
// next.config.ts
import type { NextConfig } from "next"

const isDev = process.env.NODE_ENV === "development"

const config: NextConfig = {
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },  // Tailwind v4
  // Rewrites are not supported with output: "export", and `next dev` errors on an export.
  // So: export in the build, rewrite in development. (A `rewrites` key in the build, even
  // returning [], triggers the export warning, so it is only set in development.)
  ...(isDev
    ? { rewrites: async () => [{ source: "/api/:path*", destination: "http://localhost:8000/api/:path*" }] }
    : { output: "export" }),
}

export default config
```

- **Not available in an export:** route handlers that read the request, server actions, cookies, middleware
  (`proxy`), redirects, rewrites, headers, and `next/image` with the default loader. None is needed here. Data comes from
  FastAPI only.
- **Development is not an export.** `next dev` would accept a feature the export rejects, so `next build` (also
  run by the Docker build) is the check.
- **No runtime configuration.** Every URL is relative (`/api/...`), so there are no `NEXT_PUBLIC_*` variables and
  the same build runs on any host.
- **No external URLs at runtime.** The site is offline: no CDN fonts, scripts or icons. Fonts are bundled from
  `@fontsource` packages (below).
- **SSE through the dev rewrite.** Checked with `curl`: the rewrite holds the response headers until the first
  body byte, then streams. `EventSource` only opens on the headers, so the backend sends a `: connected` comment
  as soon as a client subscribes. The rewrite also **gzips** the stream when the browser accepts it, and a
  compressed stream is buffered: the browser got no events at all (`curl` without `--compressed` hides this).
  The backend sends `Cache-Control: no-store, no-transform`, which the rewrite honours. Two more rewrite quirks:
  a backend that dies uncleanly turns into a 500 (`EventSource` closes for good, the hook reopens it), and a
  backend that shuts down gracefully keeps the browser's stream open until it exits. Production has no proxy.
- **No `next/font/google`.** It downloads the font at build time, so an offline build would fail. The shadcn CLI
  adds Geist this way on `init`; it was replaced. Barlow (text, 400–700) and JetBrains Mono (times, durations,
  numbers, 400–600) come from `@fontsource/barlow` and `@fontsource/jetbrains-mono`: one CSS `@import` per weight at
  the top of `globals.css`. Tailwind inlines them and Turbopack copies the `.woff2`/`.woff` files to
  `out/_next/static/media/`, referenced by relative URLs. Each weight brings every subset; the browser downloads only
  the ones its text needs (`unicode-range`). `tokens.test.ts` fails on any `http(s)://` in `globals.css`.

### The screen runs in the browser only

The export prerenders `page.tsx` at build time, where there is no `window`, no `localStorage` and no backend.
Leaflet touches `window` on import, so the whole screen is loaded client-side behind one boundary:

```tsx
// app/page.tsx
import { OperatorScreenLoader } from "@/components/screen/operator-screen-loader"

export default function Page() {
  return <OperatorScreenLoader />
}
```

```tsx
// components/screen/operator-screen-loader.tsx
"use client"

import dynamic from "next/dynamic"
import { OperatorScreenSkeleton } from "./operator-screen-skeleton"

// ssr: false is only allowed inside a Client Component, which is why this file exists.
const OperatorScreen = dynamic(
  () => import("./operator-screen").then((m) => m.OperatorScreen),
  { ssr: false, loading: () => <OperatorScreenSkeleton /> },
)

export function OperatorScreenLoader() {
  return <OperatorScreen />
}
```

- `"use client"` goes in exactly two of our files, `components/providers.tsx` and `components/screen/operator-screen-loader.tsx`. The shadcn primitives in `components/ui/` come with it from the CLI; leave it there, or the next re-add brings it back.
  Everything they import is client code already. (shadcn primitives ship with the directive; leave it.)
- The skeleton has its own file so it is in the page's first bundle. Declared inside `operator-screen.tsx`, it
  would load with the screen it is meant to stand in for.
- Everything under `operator-screen.tsx` can use `window` and `EventSource` freely.
- The exported `index.html` contains the skeleton only. The picture appears once the browser has loaded the
  screen and its first requests return.

## API modules: one hand-written module per resource

With five endpoints, a codegen step costs more than it saves. Everything about a resource lives in its module:
types, keys, requests, hooks.

```ts
// lib/api/alarms.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "./fetcher"

import type { ObjectClass } from "./site"   // declared with the zones' alarm_classes, the first user

// Types mirror the backend's Pydantic models field for field, snake_case included.

export type Ack = { operator: string; acked_at: string; acked_at_ms: number }
export type CloseReason = "left" | "lost" | "interrupted"
export type Alarm = {
  id: string
  zone_id: string
  object_id: string
  object_class: ObjectClass
  opened_at_ms: number
  last_seen_at_ms: number
  closed_at_ms: number | null
  close_reason: CloseReason | null                        // null while open
  sensors: string[]                                       // every sensor that saw the object during the stay
  lat: number
  lon: number
  ack: Ack | null
}

export const alarmKeys = {
  all: ["alarms"] as const,
  list: ["alarms", "list"] as const,
}

// Read once the event stream is open, re-read on every reconnect, kept current by `alarm` events.
export function useAlarms({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: alarmKeys.list,
    queryFn: () => apiFetch<Alarm[]>("/api/alarms"),
    enabled,
    retry: retryLive,              // until it loads: alarm events are dropped while the list is empty
    meta: { silentError: true },   // the connection banner owns live-data failures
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

// Pure, shared with the SSE handler, unit-tested. A copy without an ack is older than one with it: keep the ack.
export function upsertAlarm(list: Alarm[] | undefined, alarm: Alarm): Alarm[] | undefined {
  if (!list) return list   // not loaded yet: the initial fetch will include it
  const i = list.findIndex((a) => a.id === alarm.id)
  return i === -1 ? [...list, alarm] : list.with(i, { ...alarm, ack: alarm.ack ?? list[i].ack })
}

// Drops a closed, acknowledged alarm 15 minutes of picture clock after it closed; with no clock, keeps everything.
export function visibleAlarms(alarms: Alarm[], atMs: number | null): Alarm[]

// The work queue over visibleAlarms: next = the oldest unacknowledged (open or closed), waiting = the other
// unacknowledged ones, inHand = acknowledged and open (oldest first), closed = acknowledged and closed (newest first).
export function queueGroups(alarms: Alarm[], atMs: number | null): QueueGroups

// Alarm id → its number for this browser session: new ids get max + 1, … in opened order; never reused or changed.
// Returns `prev` itself when nothing is new. useAlarmLabels keeps the map in state (see "Alarm queue").
export function assignLabels(prev: AlarmLabels, alarms: Alarm[]): AlarmLabels

// Object id → { alarm, look }; an unacknowledged alarm inside its zone wins, then one that left, then an
// acknowledged one, then the oldest opened. atMs null (live): from open alarms, and from alarms closed as "left" and
// not acknowledged. atMs = T: as of T (review), see "Live and review mode".
export function alarmedObjects(alarms: Alarm[], atMs: number | null): Map<string, AlarmMark>

// The timeline's spans: numbered alarms over the range, clipped, in at most 3 lanes (no free lane: the third).
export function alarmSpans(alarms: Alarm[], range: TimelineRange, labels: AlarmLabels): AlarmSpan[]
```

```ts
// lib/api/picture.ts
export type PictureObject = {
  id: string
  object_class: ObjectClass
  lat: number
  lon: number
  sensors: string[]
  last_seen_ms: number
}
// since_ms: picture clock, when the sensor entered this state
export type SensorHealth = { sensor: string; state: "ok" | "booting" | "silent"; since_ms: number }
export type Picture = {
  at_ms: number | null          // null when there is no picture (before the first step, or nothing saved at T)
  oldest_at_ms: number | null   // the oldest saved picture: the timeline's left end
  objects: PictureObject[]
  sensors: SensorHealth[]       // one per sensor of the site; empty when there is no picture
}

export const pictureKeys = {
  all: ["picture"] as const,
  live: ["picture", "live"] as const,
  saved: ["picture", "at"] as const,   // every saved picture read so far
  at: (atMs: number | null) => ["picture", "at", atMs] as const,
}

// The live picture: read once the event stream is open (connection flow, below), kept current by SSE.
export function usePicture({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: pictureKeys.live,
    queryFn: () => apiFetch<Picture>("/api/snapshot"),
    enabled,
    retry: retryLive,
    meta: { silentError: true },
  })
}

// The saved picture at T, read only in review (atMs !== null). Final once read (staleTime: Infinity), until a
// reconnect or a feed that started over: useEventStream then marks the ones read so far to be read again.
export function useSnapshot(atMs: number | null) {
  return useQuery({
    queryKey: pictureKeys.at(atMs),
    queryFn: () => apiFetch<Picture>(`/api/snapshot?at=${atMs}`),
    enabled: atMs !== null,
    placeholderData: keepPreviousData,   // scrubbing keeps the last frame until the next arrives
    meta: { silentError: true },         // the review bar names a failed read
  })
}

// From max(oldest_at_ms, at_ms − 15 min) to the live at_ms; null when there is nothing to scrub over.
export function timelineRange(live: Picture | undefined): TimelineRange | null

// Every sensor, for the sensors popover: not ok first (oldest first, then id), then the ok ones by id.
export function sensorRows(picture: Picture | undefined): SensorHealth[]
```

- No alarm data on a picture. The map takes its highlight from the alarm list (`alarmedObjects(alarms, atMs)`),
  live and in review, so the map and the list are drawn from the same records and a saved picture stays final.
- Hand-written types are the one place drift can creep in. When a Pydantic schema changes, change its type in the same commit.
- Query keys come from the key factory, never as inline arrays.
- Cache updates are pure functions (`upsertAlarm`), shared by mutations and SSE, and unit-tested.
- A component-specific reaction to success (a toast) goes in `mutate(id, { onSuccess })` at the call site.
  The module only updates the cache.

### The fetcher (`lib/api/fetcher.ts`)

Every failed request becomes one `ApiError` type.

```ts
export class ApiError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(`HTTP ${status}`)              // never the server's text
    this.name = "ApiError"
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body != null && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("Content-Type", "application/json")
  }

  const response = await fetch(url, { ...init, headers })   // relative: same origin (dev: rewritten)

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
```

URLs are always relative. In production the UI and the API share an origin; in development the rewrite in
`next.config.ts` forwards `/api` to the backend, so no CORS setup is needed in either case.

## Live data: SSE into the query cache (`lib/api/events.ts`)

Components never know whether data came from a fetch or a push: SSE events are written into the same cache the
queries read.

```ts
export type ServerEvent =
  | { type: "tracks"; data: Picture }                              // 1 Hz
  | { type: "alarm"; data: Alarm }                                 // opened, updated, closed, acked
// Sensor states arrive in `tracks`: there is no `sensor` event.

export type ConnectionStatus = "connecting" | "live" | "reconnecting"

export function applyEvent(queryClient: QueryClient, event: ServerEvent) {
  switch (event.type) {
    case "tracks":
      return queryClient.setQueryData(pictureKeys.live, (prev?: Picture) => prev && { ...prev, ...event.data })
    case "alarm":
      return queryClient.setQueryData(alarmKeys.list, (prev?: Alarm[]) => upsertAlarm(prev, event.data))
  }
}

// enabled: open only once the site has loaded (connection flow).
export function useEventStream({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [freshAt, setFreshAt] = useState<number | null>(null)   // wall time the picture last looked current

  useEffect(() => {
    if (!enabled) return
    let source: EventSource
    let reopen: ReturnType<typeof setTimeout> | undefined
    let lastAtMs: number | null | undefined
    let lastClockMs: number | null = null   // the last picture clock seen

    const open = () => {
      source = new EventSource("/api/events")
      source.onopen = () => {
        setStatus("live")
        setFreshAt(Date.now())
        // Subscribed first, then re-read, so a reconnect always ends with a fresh picture.
        queryClient.invalidateQueries({ queryKey: pictureKeys.all })   // live, and the saved ones read so far
        queryClient.invalidateQueries({ queryKey: alarmKeys.all })
      }
      source.onerror = () => {
        setStatus("reconnecting")
        if (source.readyState === EventSource.CLOSED) {      // an error status: EventSource gave up for good
          source.close()
          reopen = setTimeout(open, REOPEN_AFTER_MS)
        }                                                    // otherwise it retries by itself
      }
      for (const type of ["tracks", "alarm"] as const) {
        source.addEventListener(type, (e) => {
          const event = { type, data: JSON.parse((e as MessageEvent).data) } as ServerEvent
          applyEvent(queryClient, event)
          if (event.type === "tracks" && event.data.at_ms !== null) {
            // The clock went back: the feed started over, and the saved pictures read so far are another run's.
            if (lastClockMs !== null && event.data.at_ms < lastClockMs) {
              queryClient.invalidateQueries({ queryKey: pictureKeys.saved })
            }
            lastClockMs = event.data.at_ms
          }
          if (event.type === "tracks" && event.data.at_ms !== lastAtMs) {   // changed, not greater (below)
            lastAtMs = event.data.at_ms
            setFreshAt(Date.now())                          // the picture clock moved: sensor data is flowing
          }
        })
      }
    }
    open()
    return () => {
      clearTimeout(reopen)
      source.close()
    }
  }, [enabled, queryClient])

  return { status, freshAt }
}
```

- `useEventStream` is called **once**, in `operator-screen.tsx`. Its result goes to `useConnectionProblem`, whose
  text feeds the connection banner and greys the sensors pill, and `status !== "connecting"` enables `usePicture`:
  site, then events, then the snapshot.
- `EventSource` reconnects by itself after network errors, but gives up for good if the server answers with
  an error status (`readyState === CLOSED`). The hook closes it and opens a new one after a delay.
- **Connected is not the same as up to date.** The SSE connection can be fine while the backend has lost the
  sensor feed. The backend still sends `tracks` every second in that case, with an `at_ms` that no longer
  moves. So staleness is measured on the picture clock: if `at_ms` has not changed for 5 s
  (`Date.now() - freshAt`), the picture is stale, whatever `status` says. A stream that stops delivering events
  trips the same check. Why 5 s: `at_ms` is the whole second of the picture clock a picture was built on,
  and the backend builds one picture per second of that clock: 1,200 pictures in the 1,200 s recording, at most
  1.3 s apart by arrival. The 5 s leave room for the 1 s tick, the banner's 1 s re-check and a short stall on
  the network. It is also the limit for one silent sensor.
- **"Changed", not "greater".** The backend restarts its picture clock when its sensor feed reconnects (see
  backend-patterns, Ingest), so `at_ms` can go back. The stream opening also counts as fresh.
- **Known gap:** an event that arrives while the re-read is in flight is applied and then overwritten by the
  older response. See "Connection flow" in `architecture.md`.

### Connection banner

For an operator, a frozen map that looks live is the worst failure. Live-data problems are shown as a persistent
banner over the map (`reconnecting`, stale for N s, or the site read retrying before the stream is tried), never
as a toast that disappears. A site read that failed for good (a 4xx, not retried) gets no banner: it would promise a
map that never comes, and the map area says it could not be loaded. Live queries use `meta: { silentError: true }` so the central handler doesn't also
toast them.

The top bar's connection pill says whether the screen is connected: *Connecting…*, *Feed connected*, *No new data*
or *Server unreachable*. The event stream's status decides (`connectionState` in `connection-pill.tsx`); before the
stream is tried, a site read that has failed already counts as unreachable. Connected but stale (the banner's "no
sensor data" case) reads *No new data* in amber, so the top bar never says all is well while the banner says not. Not `/api/health`: a one-off read never updates,
and polling it is a second check that can disagree with the stream. Connected, a green ring goes out from the dot
once per new picture (each change of `freshAt`), so the operator sees pictures arriving; none under reduced motion.
Stale and unreachable are amber, like the banner: degraded, not an alarm. While the banner shows, an amber hatch lies over the
map (`stale-hatch`), so a frozen picture never looks live.

### Sensors pill

The third pill in the top bar (`SensorStatus` in `components/sensors/sensor-status.tsx`): grey *Sensors N of M ok*
while every sensor is ok, amber while one is `booting` or `silent`. It never names sensors. With no live picture it
says *Sensors* with no count, never "0 of 0". Clicking opens a popover listing every sensor (`sensorRows`): the ones
that are not ok first, oldest first, with their state, since when (site time of `since_ms`) and for how long (to
the live `at_ms`, both on the picture clock); then the ok ones, grey. Booting and silent are both amber: silent is
dashed, booting a solid outline, like the map markers. Hovering or focusing a row highlights that sensor on the map
(a thicker outline). The pill always reads the live picture, like the alarm queue; while the connection banner
shows, the states are out of date, so the pill is grey and the popover is titled *Last known · time*. A sensor
state needs no acknowledgement. The sensor's map marker follows the picture on screen, so in review the markers
show the states at `T`.

## Live and review mode

```tsx
// components/screen/operator-screen.tsx
const [review, setReview] = useState<Review | null>(null)          // null = live; { atMs, alarmId }
const reviewAtMs = review?.atMs ?? null
const live = usePicture({ enabled: stream.status !== "connecting" })
const snapshot = useSnapshot(reviewAtMs)
const shown = reviewAtMs === null ? live.data : snapshot.data       // in review, never the live picture
const alarmed = useMemo(
  () => alarmedObjects(alarms.data ?? NO_ALARMS, reviewAtMs === null ? null : (shown?.at_ms ?? reviewAtMs)),
  [alarms.data, reviewAtMs, shown?.at_ms],
)
```

- **Live** (`null`): the map renders the live picture, kept current by SSE.
- **Review** (`T`): dragging the timeline sets `T`; the map renders the saved picture at `T`. Two queries run: the
  live one keeps updating from SSE (the queue's durations and the slider's right end read it, and "back to
  live" is instant), and the snapshot. With no frame yet the map is empty, never the live picture.
- **The review state** is `review: { atMs, alarmId } | null` (`Review`, `lib/highlight.ts`). `alarmId` is the
  alarm being replayed, or `null` when review came from dragging. The timeline's `onReview(atMs)` keeps the current
  `alarmId`; going live (`onReview(null)`, *Back to live*, the *Live* button, a thumb released at the right end)
  clears both, so a selection cannot outlive review. The replayed alarm is the only one the map follows (lines,
  ringed sensors, dimming): none in live, none in review by dragging, and hover never changes it.
- **Replay** (the history icon on the Next up card and on every queue row) sets both: `T = replayStart(alarm,
  range)` (`lib/api/alarms.ts`), 3 s before `opened_at_ms`, clamped to the left end, `null` when the alarm opened
  before it. From review it jumps to that alarm's start and selects it. It cannot race the slider: Base UI commits
  a keyboard move at once (no pending send) and a drag holds the pointer. The review bar then reads "Replaying alarm
  N" before the picture text.
- **A click on an alarm pin** selects its alarm too (`canSelect` and `select` on the screen). In review it keeps `T`
  and sets only `alarmId`: the pin is on the map at `T`, and jumping would take that picture away. From live it is
  the pin's Replay, and it does nothing when that Replay cannot (the alarm opened before the left end). The hover
  label adds "click to replay" when a click selects. Enter on a focused pin does the same: Leaflet makes markers
  focusable but turns Enter into a click only for a marker with a popup, so `AlarmPin` handles `keypress` itself.
- **Review is blue**: the mode pill reads REVIEW and `T`, the map gets a blue frame, the review bar is blue.
- The **alarm queue stays live in both modes**: reviewing the past must not hide a new alarm. The connection
  banner and the sensors pill keep their rules: they report on the live side.
- **Alarm spans** sit above the slider (`alarmSpans`): each numbered alarm from opened to closed (or the right end
  while open), open red and closed grey, its number above its start, in at most three 4 px lanes; a span with no
  free lane shares the third, so the bar never grows. They use the label's thumb-centre maths. The right end is a
  *Live* button, which also drops a pending send.
- **The range** is `timelineRange(live)`: from `max(oldest_at_ms, at_ms − 15 min)` to the live `at_ms`. After a
  backend restart it starts at the first save; after a feed gap 900 saves reach back further than 15 minutes, which
  is why the `max`. It is `null` (slider disabled) with no clock, nothing saved, a single save, or a clock behind the
  saves (the first seconds after a feed reconnect, when its first lines are late). A feed that started over drops its
  saves, so the range starts again at the first new one.
- **The thumb.** `TimelineBar` owns it while it moves. `T` is rounded to the second and sent 150 ms after the last
  move (a hand-written timer, cleared on unmount) or at once on release, so dragging doesn't fire a request per
  pixel and nearby positions share cache entries. A thumb released at the right end returns to live; "at the right
  end" is decided as the thumb moves, so a right end that moved on meanwhile still counts. In live the thumb follows
  the right end; in review it stays at `T`, at the left end if `T` has fallen behind it, with `T` still named under
  it. The label sits at the thumb's centre, which the slider keeps inside the track (`thumbAlignment="edge"`), and
  never hangs past either end. A range that goes `null` mid-drag replaces the slider, so its release never comes:
  the bar then forgets the thumb (a pending send still goes).
- **The review bar** (blue, across the top of the map, with a blue frame around it) names the picture on screen
  and holds the one "Back to live" button: the save at `T` and how long ago on the picture clock; a save older than
  `T` (a feed gap) with both times; no save at or before `T` (`at_ms: null`); the first read in flight; the next
  frame loading (`isPlaceholderData`); a failed read. The REVIEW tag says the mode once and the text does not repeat
  it; the status region (`role="status"`) wraps both, so the tag is announced with the text.
- A snapshot never changes once saved: it is what the system knew at that second, and late data does not
  rewrite it. That is why past snapshots are cached for good.
- **Marking at T**, from the alarm list: an object is alarmed when its alarm has `opened_at_ms ≤ T` and
  `closed_at_ms` is null or `> T` (the closed time is the first second outside the zone), and drawn as
  acknowledged when `ack.acked_at_ms ≤ T`. After a "left" close it stays marked, with the left look, until
  `ack.acked_at_ms ≤ T` (never, while unacknowledged). `T` here is the time of the picture on screen, which differs from the
  slider's `T` only inside a feed gap. The marking reads the cached list, which only `visibleAlarms` filters for
  display, so an alarm stays in it until the list is fetched again. One case loses a marking: the operator stays in
  review until `T` is more than 15 minutes behind live, and the browser's event stream then reconnects. The fetch
  drops acknowledged alarms closed more than 15 minutes ago, and one that covered `T` is no longer drawn there.

## Error handling: the server's words never reach the user

The backend returns `{ error, message, details }`. The UI shows copy you wrote, chosen by status (and, where
useful, by `error` code). It never shows `message`, `body` or `error.message`.

```ts
// lib/messages.ts
export const messages = {
  errors: {
    notFound: "Not found.",
    alarmNotFound: "This alarm no longer exists.",
    validation: "Some of the data is invalid.",
    unavailable: "The service is busy. Try again in a moment.",
    generic: "Something went wrong. Please try again.",
  },
  connection: {
    reconnecting: "Connection lost. Alarms and the live picture are not updating.",
    stale: (seconds: number) => `No sensor data for ${seconds} s. Alarms and the live picture may be out of date.`,
  },
  alarms: {
    none: "No alarms.",
    acknowledged: "Alarm acknowledged.",
  },
} as const
```

```tsx
// lib/api/query-provider.tsx
export function toastForError(error: unknown) {
  if (!(error instanceof ApiError)) return toast.error(messages.errors.generic)
  const code = (error.body as { error?: string } | null)?.error
  if (code === "ALARM_NOT_FOUND") return toast.error(messages.errors.alarmNotFound)
  switch (error.status) {
    case 404: return toast.error(messages.errors.notFound)
    case 422: return toast.error(messages.errors.validation)
    case 503: return toast.error(messages.errors.unavailable)
    default:  return toast.error(messages.errors.generic)
  }
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.silentError === true) return     // live data: the banner owns it
        if (query.state.data !== undefined) return       // failed background refetch: data already on screen
        toastForError(error)
      },
    }),
    mutationCache: new MutationCache({ onError: toastForError }),  // the operator just acted: always toast
    defaultOptions: {
      queries: {
        staleTime: Infinity,          // data is static (site), pushed (live) or fixed (past snapshots)
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 1 && isRetryable(error),   // live reads override it: retryLive
      },
    },
  }))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
```

- Don't wrap hooks in `try/catch` to toast. The provider already did.
- Handle `error` in a component only when it needs a different outcome: an inline message or a retry button.
- 4xx errors aren't retried, because the answer won't change. 5xx gets one retry (`isRetryable` in `fetcher.ts`).
- Live reads (`usePicture`, `useAlarms`) use `retry: retryLive`: they retry until they load, with the default
  backoff (capped at 30 s). Only a reconnect reads them again, and SSE events are dropped while the cache is
  empty, so a read that gave up while the stream stayed up would leave the map or the alarm list empty for good.
  `useSite` uses it too: the stream opens only once the site has loaded, so a site read that gave up would leave
  the screen without a map and without a stream until a manual reload.
- `staleTime: Infinity` matters: with a finite value, Query refetches in the background and can overwrite newer
  SSE data with an older response.

## Using the hooks

The screen owns the alarm list: it calls `useAlarms` (enabled like the picture, once the stream is open) and
passes the data down, to the queue and, through `alarmedObjects`, to the map. Two callers would be two owners.
It also owns the UI state the queue and the map share: the highlight, the review state (with the replayed alarm) and
the map focus request.

```tsx
// components/screen/operator-screen.tsx
const alarms = useAlarms({ enabled: stream.status !== "connecting" })
const labels = useAlarmLabels(alarms.data)                       // session numbers: row badge, pin, span
const groups = alarms.data && queueGroups(alarms.data, live.data?.at_ms ?? null)   // the map needs groups.next
const [highlight, setHighlight] = useState<Highlight>(null)      // { kind: "alarm" | "sensor", id } | null
const [focus, setFocus] = useState<MapFocusRequest | null>(null) // Show on map: { lat, lon, seq }
const focusedId = review?.alarmId ?? null                        // the map follows the replayed alarm only
// <AlarmQueue groups={groups} labels={labels} highlightedAlarmId={highlightedAlarmId(highlight, review)} onHighlight=… onShowOnMap={showOnMap} />
// <SiteMap … alarmed={alarmed} labels={labels} nextAlarmId={groups?.next?.id ?? null} onHighlight={setHighlight} focus={focus}
//          focusedAlarmId={focusedId} focusedObject={objectOf(focusedAlarm, shown)} highlightedSensorId=… />
```

### Alarm queue

Alarms are a work queue (`components/alarms/`):

- **Next up** (`NextUpCard`): the oldest unacknowledged alarm, open or closed, large: number badge, zone, entered
  time, duration to the live picture clock, two pills (below), the seen-by chips, then a 44 px *Acknowledge*, a 44 px *Replay*
  and a 44 px *Show on map* icon button (shadcn Tooltip). A click on the card, or on a queue row, outside its buttons
  is its *Replay* (`replayOnClick`, a pointer cursor only when the alarm can be replayed): the hover ring reads as
  "click me". A click on a button inside goes to that button alone, so a click that misses *Acknowledge* enters
  review and never acknowledges. Mouse only: the keyboard has the Replay button, and the card stays an `article`
  because it holds buttons. A closed Next up's duration stops at the close. No shortcut.
- **Object and status pills.** `ObjectPill` names the object's class with its map glyph (`lib/object-glyph.ts`),
  neutral: on the Next up card (large) and on every queue row (small). `StatusPill`, on the Next up card
  only, says where the object is, with the pin's look: "Inside the zone" (solid red dot) while open, "Left the zone
  12 s ago" (dashed red ring; "at <time>" with no picture clock) after a "left" close, "Lost at" or "Interrupted
  at <time>" (grey ring: no pin to find) otherwise. The right column of the card always says "unacknowledged".
  The queue keys the card by alarm. `useAcknowledge` ignores a click with `detail > 1` (the click count; 0 from the
  keyboard), so the second click of a double-click cannot acknowledge the alarm that slid into place, unseen: the next
  card, or the next row under *Ack*. A single click is never dropped.
- **Waiting**: the other unacknowledged ones, oldest first, each with *Ack*. **In hand**: acknowledged and open,
  with who acknowledged. **Closed**: acknowledged and closed, newest first, folded in a shadcn Collapsible. A closed
  and acknowledged alarm leaves after 15 minutes of picture clock (`visibleAlarms`, the same rule as `GET
  /api/alarms`), applied as the clock advances because no event announces it.
- `useAcknowledge(alarm)` wraps `useAcknowledgeAlarm` with the operator and the success toast; the card and the
  rows share it.
- **Numbers** (`useAlarmLabels`): an alarm gets a number the first time this browser sees it, in `opened_at_ms`
  order, never reused or changed, also across a refetch on reconnect. It uses React's "adjust state while
  rendering" pattern: `assignLabels(labels, alarms)` runs during render and, only when it returns a new map,
  `setLabels(next)`; React re-renders at once, before the browser paints, and no effect runs a frame late.
  `assignLabels` returns the same map when nothing is new, so this settles in one pass.
- **Replay** (`ReplayButton`, lucide `History`): on the card, between *Acknowledge* and *Show on map*, and small
  and muted on every row. Pressed (`aria-pressed`, neutral fill) while its alarm is the replayed one. With no
  `replayStart` it is disabled with the tooltip "No saved pictures from when it opened"; it uses Base UI
  `focusableWhenDisabled` (`aria-disabled`, not `disabled`), because `buttonVariants` sets
  `disabled:pointer-events-none`, which would kill the hover and the tooltip. Since it still takes hover,
  `aria-disabled:` classes undo the variant's hover background, so a disabled button looks the same on hover. A row keeps its duration and time on
  one line (`whitespace-nowrap`); the zone name truncates, and the time wraps to the next line as one unit.
- **Seen by chips** (`SeenByChips`, Next up card only): one per sensor in `alarm.sensors`, in id order. Live: filled
  while the sensor is in `fresh_sensors` of the alarm's object in the live picture (`objectOf(alarm, picture)`),
  outline otherwise; the state is in the accessible name. In review they are plain: T is answered by the map.
- **Highlight**: hovering or focusing a row or the card sets `{ kind: "alarm", id }`, which rings that row or card
  and changes nothing on the map: the map follows a click (Replay), never hover. `Highlight` stays hover/focus only.
  The queue rings `highlightedAlarmId(highlight, review)` (`lib/highlight.ts`): the hovered alarm, else the replayed
  one. A sensor highlight leaves the alarm slot empty, so the replayed alarm keeps its ring. Hovering a pin
  highlights its row. A sensors-popover row sets
  `{ kind: "sensor", id }`. Each of these uses `useHighlightWhileActive(id, onHighlight)` (`lib/highlight.ts`), not
  bare mouseenter/leave: an element that unmounts or changes alarm under the pointer gets no mouseleave, so the hook
  reports the id it shows now and clears it on unmount (the popover closed with Escape, a pin whose object left,
  the next alarm taking the card after an acknowledge).
- **Coloured outline buttons** (the amber sensors pill, the red Ack): the shadcn outline variant has its own
  `hover:`, `aria-expanded:` and `dark:` text and border classes, which `cn` does not merge with a plain
  `text-caution`; repeat the colour under each of those variants.
- A zone the site no longer has (the file changed since the alarm was stored) shows the alarm's `zone_id`.
- While loading, return a skeleton, never `null`.
- Fetch where the data's owner is and pass props down. Two siblings calling the same hook means two owners of
  one piece of state.

## Operator (`lib/operator.ts`)

No login: the screen opens as a fixed demo user; the top bar ends with its initials and name ("Signed in as
<name>" on hover).

```ts
export const OPERATOR = "Alex Rivera"
```

- `use-acknowledge.ts` sends it in the ack body; the top bar shows it. Nothing else reads it.
- The backend trusts the name as sent. This stands in for authentication, which a real site needs (see
  "What I did not verify" in `DECISIONS.md`): there the operator would come from the session, not the body.

## Map (`components/map/`)

react-leaflet on Leaflet.

- **No tile layer.** The site is offline, so there is no basemap to fetch. The map is vector layers only
  (zones, sensors, objects) on a plain background, fitted to the site bounds, with Leaflet's scale control for
  distance. A real site would serve tiles from the local server.
- Import `leaflet/dist/leaflet.css` once, in `site-map.tsx`. It is package CSS, so it stays with the map rather
  than in `styles/`.
- **Static layers render once.** Zones (with their buffers) and sensors come from `useSite()`; give the layers a
  stable `key`, memoise their style, and wrap the layer components in `memo`, so the 1 Hz object update that
  re-renders `SiteMap` never re-renders or rebuilds them. Leaflet draws polygon holes from
  the GeoJSON inner ring natively.
- **Objects are keyed by `id`.** A position change then moves the existing marker (`setLatLng`) instead of
  remounting it. An object with no alarm is a `Marker` with a constant `DivIcon` per class (`objectIcon`), so a
  1 Hz update never touches its element.
- **Styled by CSS, not path colours.** `lib/map-style.ts` holds class names, widths, dashes and icons; the colours
  are rules in `globals.css` ("Map") that read the theme tokens, so a theme switch restyles the map with no Leaflet
  call. A CSS property beats the `stroke`/`fill` attributes Leaflet writes on a path. Those rules are unlayered:
  `leaflet.css` is unlayered, and unlayered CSS beats any `@layer`. They are scoped by `.site-map` (the wrapper
  `SiteMap` renders), which also out-ranks Leaflet's own selectors.
- **Leaflet reads `className` only when it creates a path.** react-leaflet creates a `CircleMarker` with
  `pathOptions` nested, adds it to the map, and only then applies `pathOptions` with `setStyle`, too late for the
  class. So sensors pass their style as the marker's own props, and the key holds the look
  (`${id}:${state}:${highlighted}`): a new look is a new marker, which also drops a recovered sensor's dash.
- **Neutral unless alarmed.** Zones and buffers grey, objects grey by glyph, all in one 14 px box with the same
  weight (`lib/object-glyph.ts`): drone a filled diamond, person a filled disc, vehicle a filled wide bar, bird a
  wing stroke, unknown a dashed ring around a dot. The glyphs are SVG markup in `currentColor`, put in each marker
  by its `DivIcon` and in the object pill, so the map and the cards draw a class the same way; the map paints them
  `--object`, the pills `--fg`. Sensors grey; booting amber, silent amber and dashed. A decorative 50 px grid on the
  map ground (fixed, not metric: the scale bar gives distance).
- **Alarm pins** (`AlarmPin`): an alarmed object is a numbered disc, solid red until acknowledged, then a red
  outline, above the others (`zIndexOffset`). An object that left its zone while its alarm is unacknowledged keeps
  its pin with a dashed red outline (`alarm-pin--left`) and an outlined label "drone · left 12 s ago" (from the
  close to the clock of the picture on screen), until the alarm is acknowledged or the object ends: the operator
  asked to acknowledge it can still find it. `alarmPinIcon` caches its icons, so react-leaflet calls `setIcon`
  only when the look changes. A click selects its alarm (see Review). The Next up pin and the replayed one keep
  their label above them ("person 10 s");
  the others show it on hover. Leaflet fixes a tooltip's `permanent` when it creates it, so the two kinds are two
  `Tooltip`s with different keys, and the left label (its own className) a third. A closed alarm marks nothing,
  except the left look above.
- **The focused alarm and object.** `SiteMap` takes `focusedAlarmId` (the replayed alarm; `null` in live and in
  review by dragging) and `focusedObject` (the object of the picture on screen with the alarm's `object_id`, or
  `null`). The pin ring and label, and the fading of other objects, follow the focused alarm. A focused object that is not a pin in the picture on screen (in review
  before `opened_at_ms`, or after `closed_at_ms` while the object is still tracked) keeps its grey shape
  (`map-object--focused`), is never faded, gets a neutral ring and the permanent label "Alarm N"; from
  `opened_at_ms` it is the red pin. If the object is a pin for another alarm (one object, two zones) the ring and
  label still go on it.
- **Sensor lines** (`SensorLines`, under the objects, above zones): for each sensor in the focused object's
  `fresh_sensors` (the sensors with a track updated in the last 3 s, so a sensor that stopped reporting drops out
  second by second in replay), a dashed neutral line (`map-sensor-line`, `--fg-muted`, non-interactive) from the
  sensor's site position to the object. The key is `${alarmId}:${sensorId}` and the class never changes, so the
  points update in place every second. No focused object, no lines. `SensorMarkers` takes `highlightedIds`: every
  sensor with a line gets the highlight ring, plus the popover's hovered sensor.
- **Show on map** (`MapFocus`, inside the `MapContainer`): flies to the object in the picture on screen, or to the
  alarm's own `lat`/`lon` when the object is not there (lost, or not yet there at `T`), zooming in to 18 unless
  already closer. Each request carries a new `seq`, so the same place can be asked for twice.

## Time (`lib/time.ts`)

- Every timestamp is sensor time in epoch ms (`*_ms`), the same clock as the backend.
- Display in the **site's** timezone (`site.timezone` from `/api/site`, `Europe/Berlin`), not the browser's.
- **Always show the UTC offset.** The recording crosses the end of daylight saving time: 600 s in, site time
  goes from 02:59:59 (UTC+2) back to 02:00:00 (UTC+1). Without the offset the timeline appears to jump back an
  hour.

  ```ts
  // "02:59:59 GMT+2". timeStyle cannot be combined with timeZoneName, so the parts are listed.
  new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "shortOffset",
  })
  ```

- Never order or subtract formatted times. Sorting, durations and the slider all work on epoch ms.
- The ack time in the alarm queue is `ack.acked_at_ms`, formatted like every other time. `ack.acked_at` is the
  wall-clock audit record and is not shown.
- Example to keep in a test: the fuel-store alarm opens at `02:59:15 GMT+2` and closes at `02:00:48 GMT+1`. Its
  duration is 93 s.
- "Since" durations are measured against the picture clock (`live.at_ms`), not `Date.now()`, so they stay right
  under a sped-up replay. They keep counting because `tracks` updates `at_ms` every second.

## Components and primitives

- **Need a UI primitive? Use shadcn.** Before writing a button, input, dialog, popover, slider, tooltip, badge or
  similar, add the shadcn component (`npx shadcn@latest add <name>`) and build on it. Hand-write a primitive only
  when shadcn has none, and put it in `components/ui/` under the same rules. Don't add a second component library.
- shadcn primitives in their Base UI variant go in `components/ui/`, added with the shadcn CLI. Add only what is
  used (button, badge, slider, popover, dropdown-menu, tooltip, collapsible, alert, skeleton, sonner). Point `tailwind.css` in `components.json` at
  `src/styles/globals.css`: the CLI defaults to `src/app/globals.css` and would write the theme there.
- Base UI composes with the `render` prop, never `asChild`. That means `<TooltipTrigger render={<Button />}>`.
  Generic shadcn examples are written for Radix and are wrong here.
- Don't add `"use client"` to your own components: the two boundary files already cover them.

## Providers (`app/layout.tsx`, `components/providers.tsx`)

```tsx
// app/layout.tsx
import "@/styles/globals.css"
import { Providers } from "@/components/providers"

export const metadata = { title: "Site picture" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>   {/* next-themes sets the class first */}
      <body className="h-full font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
```

```tsx
// components/providers.tsx
"use client"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryProvider>
        <TooltipProvider delay={300}>
          {children}
          <Toaster />
        </TooltipProvider>
      </QueryProvider>
    </ThemeProvider>
  )
}
```

- `TooltipProvider` (from `components/ui/tooltip.tsx`) sets `delay={300}`: Base UI's default is 600 ms, which is
  slow for icon buttons, and the shadcn provider's 0 flashes on a pass-over. Adjacent tooltips then open at once.

### Theme and tokens

- **Auto / Dark / Light**, chosen in the top bar's theme menu (shadcn DropdownMenu with a radio group).
  `next-themes` stores the choice in `localStorage` and sets `dark` (or nothing) on `<html>`; Auto follows the
  system. Before it has mounted the theme is unknown, and the menu shows Auto.
- **Design tokens** are CSS variables in `globals.css`: light in `:root`, dark in `.dark`, the same 16 names in
  both (`bg`, `surface`, `raised`, `line`, `fg`, `fg-muted`, `map`, `map-grid`, `zone`, `object`, `alarm`,
  `alarm-text`, `on-alarm`, `ok`, `caution`, `review`). `@theme inline` turns each into a Tailwind colour
  (`bg-surface`, `text-fg-muted`, `border-alarm/55`); tints use opacity modifiers, not extra tokens. shadcn's own
  variables (`--background`, `--muted-foreground`, …) are defined from the tokens, so the primitives follow.
  Secondary text is `fg-muted`, not `muted`: shadcn's `muted` is a surface colour. `tokens.test.ts` checks both
  themes define the same names.
- **Colour only for meaning**: red (`alarm`) an alarm to act on, amber (`caution`) degraded (connection, sensors),
  blue (`review`) looking at the past, green (`ok`) live. Everything else is `fg`, `fg-muted`, `line`, `zone`,
  `object`.

The App Router runs React Strict Mode by default, which mounts effects twice in development: `useEventStream`
must close its `EventSource` in cleanup, or there are two streams.

## Testing

Vitest + Testing Library in jsdom, set up as in the Next.js Vitest guide (`@vitejs/plugin-react`; the `@/` alias
via Vite's own `resolve.tsconfigPaths`). Vitest runs the modules directly, without the Next build.
Vitest globals are off, so `vitest.setup.ts` registers Testing Library's `cleanup` after each test.
`@babel/plugin-transform-runtime` is pinned to v7 in devDependencies: otherwise npm resolves an optional peer of
`@vitejs/plugin-react` to v8, which needs Babel 8 and conflicts with the shadcn package's Babel 7.

- **Pure functions first**: `upsertAlarm`, `queueGroups` (Next up, Waiting, In hand, Closed newest first),
  `assignLabels` (opened order, the same map on a refetch, never a reused number), `alarmSpans` (clipping, lane
  reuse, the fourth span in the third lane), `visibleAlarms` (the 15-minute edge, no clock), `alarmedObjects`
  (live: inside and unacknowledged wins, then left, then acknowledged, then the oldest; closed as "left" and
  unacknowledged marked as left, any other close ignored; at `T`: the first alarm, opened 131 s and closed 153 s,
  marked from 131 s through 152 s, left from 153 s until the ack's picture time, acknowledged from it), `timelineRange` (a full
  window, after a restart, after a gap, a single save, no clock, a clock behind the saves), `roundToSecond`,
  `applyEvent` for `tracks` and `alarm` (on a
  real `QueryClient`), the time formatters (the fuel-store alarm: `02:59:15 GMT+2` to `02:00:48 GMT+1`, 93 s; a
  duration is never negative), `toastForError` (one case per status, and `ALARM_NOT_FOUND`), `sensorRows` (problems first, oldest first, then by
  id, then the ok ones; the picture's array untouched), `tokens.test.ts` (the same tokens in both themes, no URL), `applyEvent` keeping the `sensors` array while no state changes (so the markers do not re-render).
- **Hooks on a real `QueryClient`**, with `fetch` stubbed: `useSnapshot` (nothing read while live, the previous
  frame kept while the next loads).
- **Components that branch**: the timeline bar (one debounced, rounded `T`; release sends at once; the right end
  returns to live, also after it moved on; the thumb in live, in review and behind the left end; labels across the
  offset change; disabled with no range; alarm spans in their lanes; the Live button), the review bar (one case per
  line of text), the Next up card (its times, ack as the signed-in operator, Show on map, highlight, the object and status pills
  for open, left, lost and interrupted, a closed alarm's duration stopped at the close), the alarm queue (loading, empty, the four groups, numbers, the highlighted
  row, an unknown zone), the sensors pill (count, amber, the popover's order and times, highlight, no picture, last
  known), the theme menu, the top bar's order, the mode chip, object markers (shapes, numbered pins, the left pin
  and its label, the Next up and highlighted labels, pin → row), `MapFocus` (one flight per request), the screen (the hooks' `enabled`, the
  signed-in operator; review and back to live, the queue unchanged in review, the marking as of the picture on
  screen, the banner in review, the blue frame, the amber hatch; the sensors pill live in review while the markers
  follow `T`; Next up, row → pin, Show on map with and without the object), `useConnectionProblem` (live,
  reconnecting, stale), sensor markers (the three looks, the highlight, a new marker per look). Mock only the hook that needs a server, keeping the
  module's pure functions real (`vi.mock("@/lib/api/alarms", async (original) => ({ ...(await original()),
  useAcknowledgeAlarm: vi.fn() }))`), not `fetch`, and assert on what the operator sees. The map itself is not rendered in jsdom (Leaflet needs real layout): screen
  tests mock `components/map/site-map` and check what it gets (site, objects, highlight, focus). The map's CSS is
  checked by hand in a browser, both themes. Base UI's popover, menu and collapsible do open in jsdom on a click.
- **The Base UI slider is not driven in jsdom.** Its thumb stays `visibility: hidden` until it can measure the
  layout, so no element has the role `slider`. The timeline bar's test mocks `components/ui/slider` and calls
  `onValueChange` and `onValueCommitted` itself; the screen test mocks `components/timeline/timeline-bar` with a
  button that sends a `T`. The real slider is checked by hand.
