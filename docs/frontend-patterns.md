# Frontend patterns

A React single-page app on Vite, talking to the FastAPI backend described in
[`backend-patterns.md`](backend-patterns.md). One operator screen: live map, alarm list, timeline. No router,
no login screen. Adapted from the Genie Platform web app.

Stack: React 19, Vite, TypeScript, TanStack Query v5, Tailwind + shadcn on Base UI, react-leaflet, sonner (toasts).

## Structure

```
frontend/
  index.html
  vite.config.ts               # dev proxy /api → FastAPI
  src/
    main.tsx                   # providers, mounted once
    app.tsx                    # the one screen: map | alarm panel, timeline bar, connection banner
    api/
      fetcher.ts               # apiFetch + ApiError
      query-provider.tsx       # QueryClient + central error toasts
      site.ts                  # zones, sensors (static)
      picture.ts               # live picture + snapshot at T
      alarms.ts                # alarm list + acknowledge
      events.ts                # SSE: event types, cache updates, useEventStream
    components/
      ui/                      # shadcn primitives (Base UI variant)
      map/                     # site-map.tsx, zone-layer.tsx, object-markers.tsx
      alarms/                  # alarm-list.tsx, alarm-row.tsx, alarm-list.test.tsx
      timeline/                # timeline-bar.tsx
      connection/              # connection-banner.tsx
    lib/
      messages.ts              # all user-facing copy, including error copy
      operator.ts              # the signed-in operator (localStorage)
      time.ts                  # site-time formatting, durations
      map-style.ts             # colours and styles for zones, objects, alarms
      utils.ts                 # cn()
```

Rules:

- One `api/<resource>.ts` per backend resource, and one `components/<feature>/` folder per feature.
- Components call hooks from `api/`, never `fetch`, `apiFetch` or `EventSource` directly.
- `components/ui/` holds generic primitives only, with no API calls and no domain logic.
- Files are kebab-case. A component file exports its component by name, not as a default export.
- **No geometry in the browser.** Buffers, holes and point-in-zone live in the backend; `/api/site` sends zones
  with buffers already applied. The frontend only draws.

## API modules: one hand-written module per resource

With five endpoints, a codegen step costs more than it saves. Everything about a resource lives in its module:
types, keys, requests, hooks.

```ts
// api/alarms.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { getOperator } from "@/lib/operator"
import { apiFetch } from "./fetcher"

// Types mirror the backend's Pydantic models field for field, snake_case included.
export const OBJECT_CLASSES = ["drone", "person", "vehicle", "bird", "unknown"] as const
export type ObjectClass = (typeof OBJECT_CLASSES)[number]

export type Ack = { operator: string; acked_at: string; acked_at_ms: number }
export type Alarm = {
  id: string
  zone_id: string
  object_id: string
  object_class: ObjectClass
  opened_at_ms: number
  last_seen_at_ms: number
  closed_at_ms: number | null
  lat: number
  lon: number
  ack: Ack | null
}

export const alarmKeys = {
  all: ["alarms"] as const,
  list: ["alarms", "list"] as const,
}

export function useAlarms() {
  return useQuery({
    queryKey: alarmKeys.list,
    queryFn: () => apiFetch<Alarm[]>("/api/alarms"),
    meta: { silentError: true },   // the connection banner owns live-data failures
  })
}

export function useAcknowledgeAlarm() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (alarmId: string) =>
      apiFetch<Alarm>(`/api/alarms/${alarmId}/ack`, {
        method: "POST",
        body: JSON.stringify({ operator: getOperator().id }),
      }),
    onSuccess: (alarm) => queryClient.setQueryData(alarmKeys.list, (prev?: Alarm[]) => upsertAlarm(prev, alarm)),
  })
}

// Pure, shared with the SSE handler, unit-tested.
export function upsertAlarm(list: Alarm[] | undefined, alarm: Alarm): Alarm[] | undefined {
  if (!list) return list   // not loaded yet: the initial fetch will include it
  const i = list.findIndex((a) => a.id === alarm.id)
  return i === -1 ? [...list, alarm] : list.with(i, alarm)
}
```

```ts
// api/picture.ts
export type PictureObject = {
  id: string
  object_class: ObjectClass
  lat: number
  lon: number
  sensors: string[]
  alarm_ids: string[]          // non-empty = draw as alarmed
}
export type SensorHealth = { sensor: string; state: "ok" | "booting" | "silent"; last_seen_ms: number }
export type Picture = { at_ms: number; objects: PictureObject[]; sensors: SensorHealth[] }

export const pictureKeys = {
  all: ["picture"] as const,
  live: ["picture", "live"] as const,
  at: (atMs: number) => ["picture", "at", atMs] as const,
}

// at = null → live picture (kept current by SSE); at = T → snapshot from the backend's history.
export function usePicture(atMs: number | null) {
  return useQuery({
    queryKey: atMs === null ? pictureKeys.live : pictureKeys.at(atMs),
    queryFn: () => apiFetch<Picture>(atMs === null ? "/api/snapshot" : `/api/snapshot?at=${atMs}`),
    placeholderData: keepPreviousData,   // scrubbing keeps the last frame until the next arrives
    meta: atMs === null ? { silentError: true } : undefined,
  })
}
```

- Hand-written types are the one place drift can creep in. When a Pydantic schema changes, change its type in the same commit.
- Query keys come from the key factory, never as inline arrays.
- Cache updates are pure functions (`upsertAlarm`), shared by mutations and SSE, and unit-tested.
- A component-specific reaction to success (a toast) goes in `mutate(id, { onSuccess })` at the call site.
  The module only updates the cache.

### The fetcher (`api/fetcher.ts`)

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

  const response = await fetch(url, { ...init, headers })   // relative: Vite proxies /api

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
```

Proxy `/api` to the backend in development so the app uses relative URLs and needs no CORS setup. SSE goes
through the same proxy.

```ts
// vite.config.ts
server: { proxy: { "/api": "http://localhost:8000" } }
```

## Live data: SSE into the query cache (`api/events.ts`)

Components never know whether data came from a fetch or a push: SSE events are written into the same cache the
queries read.

```ts
export type ServerEvent =
  | { type: "tracks"; data: Pick<Picture, "at_ms" | "objects"> }   // 1 Hz
  | { type: "alarm"; data: Alarm }                                 // opened, updated, closed, acked
  | { type: "sensor"; data: SensorHealth }                         // on change

export type ConnectionStatus = "connecting" | "live" | "reconnecting"

export function applyEvent(queryClient: QueryClient, event: ServerEvent) {
  switch (event.type) {
    case "tracks":
      return queryClient.setQueryData(pictureKeys.live, (prev?: Picture) => prev && { ...prev, ...event.data })
    case "alarm":
      return queryClient.setQueryData(alarmKeys.list, (prev?: Alarm[]) => upsertAlarm(prev, event.data))
    case "sensor":
      return queryClient.setQueryData(pictureKeys.live, (prev?: Picture) => prev && upsertSensor(prev, event.data))
  }
}

export function useEventStream() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [lastEventAt, setLastEventAt] = useState<number | null>(null)

  useEffect(() => {
    const source = new EventSource("/api/events")
    source.onopen = () => {
      setStatus("live")
      // Subscribed first, then re-read: nothing published in between is lost.
      queryClient.invalidateQueries({ queryKey: pictureKeys.live })
      queryClient.invalidateQueries({ queryKey: alarmKeys.all })
    }
    source.onerror = () => setStatus("reconnecting")   // EventSource retries by itself
    for (const type of ["tracks", "alarm", "sensor"] as const) {
      source.addEventListener(type, (e) => {
        applyEvent(queryClient, { type, data: JSON.parse((e as MessageEvent).data) } as ServerEvent)
        setLastEventAt(Date.now())
      })
    }
    return () => source.close()
  }, [queryClient])

  return { status, lastEventAt }
}
```

- `useEventStream` is called **once**, in `app.tsx`. Its result feeds the connection banner.
- `EventSource` reconnects by itself after network errors, but gives up for good if the server answers with
  an error status (`readyState === CLOSED`). Handle that case: close and open a new one after a delay.
- **Connected is not the same as up to date.** The SSE connection can be fine while the backend has lost the
  sensor feed. `tracks` arrives every second, so no event for ~3 s means the picture is stale, whatever `status` says.

### Connection banner

For an operator, a frozen map that looks live is the worst failure. Live-data problems are shown as a persistent
banner over the map (`reconnecting`, or stale for N s), never as a toast that disappears. Live queries use
`meta: { silentError: true }` so the central handler doesn't also toast them.

## Live and review mode

```tsx
// app.tsx
const [reviewAtMs, setReviewAtMs] = useState<number | null>(null)   // null = live
const picture = usePicture(reviewAtMs)
```

- **Live** (`null`): the map renders the live picture, kept current by SSE.
- **Review** (`T`): dragging the timeline sets `T`; the map renders `snapshot(T)`. SSE keeps updating the live
  cache in the background, so "back to live" is instant.
- The **alarm list stays live in both modes**: reviewing the past must not hide a new alarm.
- The slider range is `[live.at_ms − 15 min, live.at_ms]`. Round `T` to the second and debounce (~150 ms), so
  dragging doesn't fire a request per pixel and nearby positions share cache entries.
- `isPlaceholderData` from `usePicture` drives a small "loading" hint on the timeline while the next frame loads.
- A snapshot within a few seconds of now can still change (sensors deliver up to ~5 s late). Older ones don't.

## Error handling: the server's words never reach the user

The backend returns `{ error, message, details }`. The UI shows copy you wrote, chosen by status (and, where
useful, by `error` code). It never shows `message`, `body` or `error.message`.

```ts
// lib/messages.ts
export const messages = {
  errors: {
    notFound: "Not found.",
    alarmNotFound: "This alarm no longer exists.",
    snapshotOutOfRange: "That moment is outside the last 15 minutes.",
    validation: "Some of the data is invalid.",
    unavailable: "The service is busy. Try again in a moment.",
    generic: "Something went wrong. Please try again.",
  },
  connection: {
    reconnecting: "Connection lost. The picture is not updating.",
    stale: (seconds: number) => `No sensor data for ${seconds} s. The picture may be out of date.`,
  },
  alarms: {
    none: "No alarms.",
    acknowledged: "Alarm acknowledged.",
  },
} as const
```

```tsx
// api/query-provider.tsx
export function toastForError(error: unknown) {
  if (!(error instanceof ApiError)) return toast.error(messages.errors.generic)
  const code = (error.body as { error?: string } | null)?.error
  if (code === "ALARM_NOT_FOUND") return toast.error(messages.errors.alarmNotFound)
  if (code === "SNAPSHOT_OUT_OF_RANGE") return toast.error(messages.errors.snapshotOutOfRange)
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
        retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500),
      },
    },
  }))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
```

- Don't wrap hooks in `try/catch` to toast. The provider already did.
- Handle `error` in a component only when it needs a different outcome: an inline message or a retry button.
- 4xx errors aren't retried, because the answer won't change. 5xx gets one retry.
- `staleTime: Infinity` matters: with a finite value, Query refetches in the background and can overwrite newer
  SSE data with an older response.

## Using the hooks

```tsx
export function AlarmList() {
  const { data, isPending } = useAlarms()
  if (isPending) return <AlarmListSkeleton />
  if (!data?.length) return <EmptyState text={messages.alarms.none} />
  return <ul>{sortAlarms(data).map((a) => <AlarmRow key={a.id} alarm={a} />)}</ul>
}
```

```tsx
export function AlarmRow({ alarm }: { alarm: Alarm }) {
  const { mutate, isPending } = useAcknowledgeAlarm()
  const ack = () => mutate(alarm.id, { onSuccess: () => toast.success(messages.alarms.acknowledged) })
  // ...
}
```

- `sortAlarms` is pure and tested: unacknowledged first, then oldest first (operators work through them in order).
- While loading, return a skeleton, never `null`.
- Fetch where the data's owner is and pass props down. Two siblings calling the same hook means two owners of
  one piece of state.

## Operator (`lib/operator.ts`)

No login screen: we assume the operator is already authenticated and their identity is in `localStorage`
(as a real SSO flow would leave it).

```ts
export type Operator = { id: string; name: string }

const KEY = "operator"
const DEV_OPERATOR: Operator = { id: "op-dev", name: "Dev Operator" }

export function getOperator(): Operator {
  const stored = localStorage.getItem(KEY)
  if (stored) return JSON.parse(stored) as Operator
  if (import.meta.env.DEV) return DEV_OPERATOR
  throw new Error("No operator session")
}
```

- Read through `getOperator()` only, never `localStorage` directly.
- The operator is shown in the header, so it's always visible who will be recorded on an ack.

## Map (`components/map/`)

react-leaflet on Leaflet.

- Import `leaflet/dist/leaflet.css` once, and undo Tailwind's preflight for map images, or tiles and markers distort:

  ```css
  .leaflet-container img { max-width: none; }
  ```

- **Static layers render once.** Zones (with their buffers) and sensors come from `useSite()`; give the layers a
  stable `key` and memoise their style, so a 1 Hz update never rebuilds them. Leaflet draws polygon holes from
  the GeoJSON inner ring natively.
- **Objects are keyed by `id`.** A position change then moves the existing marker instead of remounting it.
  `CircleMarker` keeps the cost low with dozens of objects.
- All colours and styles come from `lib/map-style.ts` (by class, alarmed or not, zone vs buffer), so the map and
  the alarm list agree. They are Leaflet path options, not Tailwind classes.
- Clicking an alarm in the list pans to its position; that's the only map ↔ list coupling.

## Time (`lib/time.ts`)

- Every timestamp is sensor time in epoch ms (`*_ms`), the same clock as the backend.
- Display in the **site's** timezone (`site.timezone` from `/api/site`, `Europe/Berlin`), not the browser's:
  `Intl.DateTimeFormat(undefined, { timeZone, timeStyle: "medium" })`.
- "Since" durations are measured against the picture clock (`live.at_ms`), not `Date.now()`, so they stay right
  under a sped-up replay. They keep counting because `tracks` updates `at_ms` every second.

## Components and primitives

- shadcn primitives in their Base UI variant go in `components/ui/`, added with the shadcn CLI. Add only what is
  used (button, badge, slider for the timeline, tooltip).
- Base UI composes with the `render` prop, never `asChild`. That means `<TooltipTrigger render={<Button />}>`.
  Generic shadcn examples are written for Radix and are wrong here.
- Use `"use client"` nowhere, since it's meaningless in a Vite SPA.

## Providers (`main.tsx`)

```tsx
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryProvider>
      <App />
      <Toaster />
    </QueryProvider>
  </StrictMode>,
)
```

`StrictMode` mounts effects twice in development: `useEventStream` must close its `EventSource` in cleanup, or
there are two streams.

## Testing

Vitest + Testing Library in jsdom.

- **Pure functions first**: `upsertAlarm`, `upsertSensor`, `sortAlarms`, `applyEvent` (on a real `QueryClient`),
  the time formatters, `toastForError` (one case per status and error code).
- **Components that branch**: the alarm list (loading, empty, acked vs not), the connection banner (live,
  reconnecting, stale). Mock the hook from `api/<resource>.ts` (`vi.mock("@/api/alarms")`), not `fetch`, and
  assert on what the operator sees.
