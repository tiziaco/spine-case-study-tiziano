# Frontend patterns

A Next.js app (App Router) exported as static files and served by the FastAPI backend described in
[`backend-patterns.md`](backend-patterns.md). One operator screen: live map, alarm list, timeline. One route,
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
      providers.tsx            # "use client": QueryProvider + Toaster (app-wide, so not in a feature folder)
      screen/
        operator-screen-loader.tsx   # "use client": loads the operator screen in the browser only
        operator-screen-skeleton.tsx # shown in the exported HTML until the screen loads
        operator-screen.tsx          # the one screen: map | sensor block and alarm panel, timeline bar, connection banner
        operator-screen.test.tsx
      ui/                      # shadcn primitives (Base UI variant); slider.tsx for the timeline
      map/                     # site-map.tsx, zone-layer.tsx, sensor-markers.tsx, object-markers.tsx
      alarms/                  # alarm-list.tsx, alarm-row.tsx, alarm-list.test.tsx
      timeline/                # timeline-bar.tsx (the slider), review-bar.tsx (the amber bar in review)
      connection/              # connection-banner.tsx (useConnectionProblem + the banner), connection-pill.tsx (header)
      sensors/                 # sensor-faults.tsx: the sensor block
    lib/
      api/                     # the backend client, one module per backend resource
        fetcher.ts             # apiFetch + ApiError
        query-provider.tsx     # QueryClient + central error toasts
        site.ts                # zones, sensors, timezone (static); ObjectClass
        picture.ts             # live picture, saved picture at T, the timeline's range
        alarms.ts              # alarm list + acknowledge
        events.ts              # SSE: event types, cache updates, useEventStream
      messages.ts              # all user-facing copy, including error copy
      operator.ts              # the operator's name, kept in localStorage
      time.ts                  # site-time formatting, durations
      map-style.ts             # colours and styles for zones, objects, alarms
      utils.ts                 # cn()
    styles/
      globals.css              # Tailwind entry + shadcn theme variables, imported once in layout.tsx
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
- **No external URLs at runtime.** The site is offline: no CDN fonts, scripts or icons. Use system fonts or
  `next/font/local`.
- **SSE through the dev rewrite.** Checked with `curl`: the rewrite holds the response headers until the first
  body byte, then streams. `EventSource` only opens on the headers, so the backend sends a `: connected` comment
  as soon as a client subscribes. The rewrite also **gzips** the stream when the browser accepts it, and a
  compressed stream is buffered: the browser got no events at all (`curl` without `--compressed` hides this).
  The backend sends `Cache-Control: no-store, no-transform`, which the rewrite honours. Two more rewrite quirks:
  a backend that dies uncleanly turns into a 500 (`EventSource` closes for good, the hook reopens it), and a
  backend that shuts down gracefully keeps the browser's stream open until it exits. Production has no proxy.
- **No `next/font/google`.** It downloads the font at build time, so an offline build would fail. The shadcn CLI
  adds Geist this way on `init`; it was replaced with a system font stack in `globals.css`.

### The screen runs in the browser only

The export prerenders `page.tsx` at build time, where there is no `window`, no `localStorage` and no backend.
Leaflet touches `window` on import and the operator is read from `localStorage`, so the whole screen is loaded
client-side behind one boundary:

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

- `"use client"` goes in exactly two files, `components/providers.tsx` and `components/screen/operator-screen-loader.tsx`.
  Everything they import is client code already. (shadcn primitives ship with the directive; leave it.)
- The skeleton has its own file so it is in the page's first bundle. Declared inside `operator-screen.tsx`, it
  would load with the screen it is meant to stand in for.
- Everything under `operator-screen.tsx` can use `window`, `localStorage` and `EventSource` freely.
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

// Three groups, each oldest first: unacknowledged (open or closed), acknowledged and open, closed and acknowledged.
export function sortAlarms(alarms: Alarm[]): Alarm[]

// Drops a closed, acknowledged alarm 15 minutes of picture clock after it closed; with no clock, keeps everything.
export function visibleAlarms(alarms: Alarm[], atMs: number | null): Alarm[]

// Object id → "unacknowledged" | "acknowledged"; "unacknowledged" wins. atMs null: from open alarms (live).
// atMs = T: as of T (review), see "Live and review mode".
export function alarmedObjects(alarms: Alarm[], atMs: number | null): Map<string, AlarmLook>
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

// The saved picture at T, read only in review (atMs !== null). Final once read (staleTime: Infinity).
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

    const open = () => {
      source = new EventSource("/api/events")
      source.onopen = () => {
        setStatus("live")
        setFreshAt(Date.now())
        // Subscribed first, then re-read, so a reconnect always ends with a fresh picture.
        queryClient.invalidateQueries({ queryKey: pictureKeys.live })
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
  text feeds the connection banner and hides the sensor block, and `status !== "connecting"` enables `usePicture`:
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

The header's connection pill says whether the screen is connected: *Connecting…*, *Connected* or *Server
unreachable*. The event stream's status decides (`connectionState` in `connection-pill.tsx`); before the stream is
tried, a site read that has failed already counts as unreachable. Not `/api/health`: a one-off read never updates,
and polling it is a second check that can disagree with the stream. Connected, a green ring goes out from the dot
once per new picture (each change of `freshAt`), so the operator sees pictures arriving; none under reduced motion.
Unreachable uses the banner's red.

### Sensor block

A block pinned at the top of the alarm panel, one row per sensor that is `booting` or `silent`, oldest first, then
by id (`sensorFaults` in `lib/api/picture.ts`). A row shows the sensor's id and state, then since when: the site
time of `since_ms` and the duration to the live `at_ms`, both on the picture clock. It clears when the sensor is
`ok` again and needs no acknowledgement. The block always reads the live picture, like the alarm list; in review its
title reads `Sensors · live`. It is hidden while the connection banner shows, because then the states are out of
date. The sensor's map marker follows the picture on screen: hollow when booting, grey and dashed when silent, so in
review the markers show the states at `T`. Its copy goes in `messages.ts` like the rest.

## Live and review mode

```tsx
// components/screen/operator-screen.tsx
const [reviewAtMs, setReviewAtMs] = useState<number | null>(null)   // null = live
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
  live one keeps updating from SSE (the alarm list's durations and the slider's right end read it, and "back to
  live" is instant), and the snapshot. With no frame yet the map is empty, never the live picture.
- The **alarm list stays live in both modes**: reviewing the past must not hide a new alarm. In review its title
  reads `Alarms · live`. The connection banner and the sensor block keep their place and their rules: they report
  on the live side.
- **The range** is `timelineRange(live)`: from `max(oldest_at_ms, at_ms − 15 min)` to the live `at_ms`. After a
  backend restart it starts at the first save; after a feed gap 900 saves reach back further than 15 minutes, which
  is why the `max`. It is `null` (slider disabled) with no clock, nothing saved, a single save, or a clock behind the
  saves (a feed that started over).
- **The thumb.** `TimelineBar` owns it while it moves. `T` is rounded to the second and sent 150 ms after the last
  move (a hand-written timer, cleared on unmount) or at once on release, so dragging doesn't fire a request per
  pixel and nearby positions share cache entries. A thumb released at the right end returns to live; "at the right
  end" is decided as the thumb moves, so a right end that moved on meanwhile still counts. In live the thumb follows
  the right end; in review it stays at `T`, at the left end if `T` has fallen behind it, with `T` still named under
  it. The label sits at the thumb's centre, which the slider keeps inside the track (`thumbAlignment="edge"`), and
  never hangs past either end. A range that goes `null` mid-drag replaces the slider, so its release never comes:
  the bar then forgets the thumb (a pending send still goes).
- **The review bar** (amber, across the top of the map, with an amber frame around it) names the picture on screen
  and holds the one "Back to live" button: the save at `T` and how long ago on the picture clock; a save older than
  `T` (a feed gap) with both times; no save at or before `T` (`at_ms: null`); the first read in flight; the next
  frame loading (`isPlaceholderData`); a failed read.
- A snapshot never changes once saved: it is what the system knew at that second, and late data does not
  rewrite it. That is why past snapshots are cached for good.
- **Marking at T**, from the alarm list: an object is alarmed when its alarm has `opened_at_ms ≤ T` and
  `closed_at_ms` is null or `> T` (the closed time is the first second outside the zone), and drawn as
  acknowledged when `ack.acked_at_ms ≤ T`. `T` here is the time of the picture on screen, which differs from the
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
passes the data down, to the list and, through `alarmedObjects`, to the map. Two callers would be two owners.

```tsx
// components/screen/operator-screen.tsx
const alarms = useAlarms({ enabled: stream.status !== "connecting" })
// Live: alarmedObjects(alarms.data ?? NO_ALARMS, null). Review: as of the picture on screen ("Live and review mode").
// <SiteMap … alarmed={alarmed} />
// <AlarmList alarms={alarms.data} site={site.data} atMs={live.data?.at_ms ?? null} operator={operator} />
```

```tsx
// components/alarms/alarm-list.tsx
export function AlarmList({ alarms, site, atMs, operator }: AlarmListProps) {
  if (!alarms || !site) return /* two skeleton rows */
  const shown = sortAlarms(visibleAlarms(alarms, atMs))
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">{messages.alarms.none}</p>
  return (
    <ul>
      {shown.map((alarm) => (
        <AlarmRow key={alarm.id} alarm={alarm} atMs={atMs} operator={operator} timeZone={site.timezone}
          zoneName={site.zones.find((zone) => zone.id === alarm.zone_id)?.name ?? alarm.zone_id} />
      ))}
    </ul>
  )
}
```

```tsx
// components/alarms/alarm-row.tsx
export function AlarmRow({ alarm, zoneName, timeZone, atMs, operator }: AlarmRowProps) {
  const { mutate, isPending } = useAcknowledgeAlarm()
  const untilMs = alarm.closed_at_ms ?? atMs ?? alarm.last_seen_at_ms   // a closed alarm's duration stops
  const acknowledge = () => {
    if (!operator) return
    mutate({ alarmId: alarm.id, operator }, { onSuccess: () => toast.success(messages.alarms.acknowledged) })
  }
  // Badge (Open / Closed) · heading · <Button disabled={!operator || isPending}> until acknowledged
  // since <opened> · <duration>; <reason> at <closed>; position · sensors; acknowledged by <name> at <acked_at_ms>
}
```

- `sortAlarms` is pure and tested: three groups, each oldest first by `opened_at_ms`: unacknowledged (open and
  closed mixed: operators work through them in order), then acknowledged and open, then closed and acknowledged.
- A zone the site no longer has (the file changed since the alarm was stored) shows the alarm's `zone_id`.
- A closed alarm shows its reason and closed time and keeps its ack button. A closed and acknowledged alarm is
  filtered out once `live.at_ms − closed_at_ms` exceeds 15 minutes. The filter runs in the list as the clock
  advances, because no event announces it. `GET /api/alarms` applies the same rule.
- While loading, return a skeleton, never `null`.
- Fetch where the data's owner is and pass props down. Two siblings calling the same hook means two owners of
  one piece of state.

## Operator (`lib/operator.ts`)

No login screen. The header has an operator name field; an ack records that name. It is kept in
`localStorage` so it survives a reload, and it works the same in development and in the exported build.

```ts
const KEY = "operator"

export const OPERATOR_MAX_LENGTH = 80   // the backend's limit (AckRequest)

// Trimmed; a blank name is no operator.
export function toOperator(input: string): string | null {
  return input.trim() || null
}

export function getOperator(): string | null {
  return localStorage.getItem(KEY)
}

export function saveOperator(input: string): void {
  const operator = toOperator(input)
  if (operator === null) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, operator)
}
```

```tsx
// components/screen/operator-screen.tsx
const [name, setName] = useState(() => getOperator() ?? "")   // safe: the screen only runs in the browser
const operator = toOperator(name)                              // what the ack sends, or null
```

- `operator-screen.tsx` owns the value and passes it down. Nothing else reads `localStorage`.
- **Acknowledge is disabled until a name is set**, and the header always shows who will be recorded.
- The name is sent in the ack body and trusted by the backend. This stands in for authentication, which a real
  site needs (see "What I did not verify" in `DECISIONS.md`).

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
  remounting it, and one constant style object per class means it is never restyled. `CircleMarker` keeps the
  cost low with dozens of objects. Checked in the browser: the same SVG nodes survive the updates and move.
- All colours and styles come from `lib/map-style.ts` (by class, alarmed or not, zone vs buffer), so the map and
  the alarm list agree. They are Leaflet path options, not Tailwind classes.
- **Two alarm looks**, from `alarmedObjects` (the alarm list): an object with an open, unacknowledged alarm is
  solid red; with only acknowledged open alarms, a red outline. Both are larger (`alarmedRadius`). A closed alarm
  highlights nothing. Like the class styles, they are two constant objects.
- Clicking an alarm in the list pans to its position; that's the only map ↔ list coupling. Not built yet.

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
- The ack time in the alarm list is `ack.acked_at_ms`, formatted like every other time. `ack.acked_at` is the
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
  used (button, badge, slider for the timeline, tooltip). Point `tailwind.css` in `components.json` at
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
    <html lang="en">
      <body>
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
    <QueryProvider>
      {children}
      <Toaster />
    </QueryProvider>
  )
}
```

The App Router runs React Strict Mode by default, which mounts effects twice in development: `useEventStream`
must close its `EventSource` in cleanup, or there are two streams.

## Testing

Vitest + Testing Library in jsdom, set up as in the Next.js Vitest guide (`@vitejs/plugin-react`; the `@/` alias
via Vite's own `resolve.tsconfigPaths`). Vitest runs the modules directly, without the Next build.
Vitest globals are off, so `vitest.setup.ts` registers Testing Library's `cleanup` after each test.
`@babel/plugin-transform-runtime` is pinned to v7 in devDependencies: otherwise npm resolves an optional peer of
`@vitejs/plugin-react` to v8, which needs Babel 8 and conflicts with the shadcn package's Babel 7.

- **Pure functions first**: `upsertAlarm`, `sortAlarms` (the three groups), `visibleAlarms` (the 15-minute edge,
  no clock), `alarmedObjects` (live: unacknowledged wins, closed ignored; at `T`: the first alarm, opened 131 s and
  closed 153 s, marked from 131 s through 152 s, acknowledged from the ack's picture time), `timelineRange` (a full
  window, after a restart, after a gap, a single save, no clock, a clock behind the saves), `roundToSecond`,
  `applyEvent` for `tracks` and `alarm` (on a
  real `QueryClient`), the time formatters (the fuel-store alarm: `02:59:15 GMT+2` to `02:00:48 GMT+1`, 93 s; a
  duration is never negative), `toastForError` (one case per status, and `ALARM_NOT_FOUND`), the operator store
  (trimmed, blank is none), `sensorFaults` (none when all are ok; oldest first, then by id; the picture's array
  untouched), `applyEvent` keeping the `sensors` array while no state changes (so the markers do not re-render).
- **Hooks on a real `QueryClient`**, with `fetch` stubbed: `useSnapshot` (nothing read while live, the previous
  frame kept while the next loads).
- **Components that branch**: the timeline bar (one debounced, rounded `T`; release sends at once; the right end
  returns to live, also after it moved on; the thumb in live, in review and behind the left end; labels across the
  offset change; disabled with no range), the review bar (one case per line of text), the alarm list (loading, empty, open with its duration to the picture clock, closed
  with its reason, acknowledged without a button, the button disabled without a name, the 15-minute filter, an
  unknown zone, the sort), object markers (the two alarm looks), the screen (the hooks' `enabled`, the operator
  field; review and back to live, the alarm list unchanged in review, the marking as of the picture on screen, the
  banner in review; the sensor block shown, cleared on `ok`, replaced by the connection banner, live in review while
  the markers follow `T`), `useConnectionProblem` (live, reconnecting, stale), the sensor block (a silent and a
  booting row, the order, the heading in review, no clock), sensor markers (the three looks and labels). Mock only the hook that needs a server, keeping the
  module's pure functions real (`vi.mock("@/lib/api/alarms", async (original) => ({ ...(await original()),
  useAcknowledgeAlarm: vi.fn() }))`), not `fetch`, and assert on what the operator sees. The map itself is not rendered in jsdom (Leaflet needs real layout): screen
  tests mock `components/map/site-map` and check it gets the site.
- **The Base UI slider is not driven in jsdom.** Its thumb stays `visibility: hidden` until it can measure the
  layout, so no element has the role `slider`. The timeline bar's test mocks `components/ui/slider` and calls
  `onValueChange` and `onValueCommitted` itself; the screen test mocks `components/timeline/timeline-bar` with a
  button that sends a `T`. The real slider is checked by hand.
