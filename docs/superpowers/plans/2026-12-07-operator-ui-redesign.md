# Operator UI Redesign ("Next Up") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the operator screen as direction B "Next Up": an alarm work queue, a trust bar with a sensors
popover, numbered alarm pins linked to the list, alarm spans on the timeline, and dark/light/auto themes from one
token set.

**Architecture:** Design tokens are CSS variables in `globals.css` (light in `:root`, dark in `.dark`), toggled by
`next-themes`. Leaflet paths are styled by CSS classes reading those variables, so a theme switch is pure CSS. New
pure functions in `lib/api/alarms.ts` and `lib/api/picture.ts` (labels, queue groups, timeline spans, sensor rows)
carry the logic; components stay small and presentational. The screen owns two bits of UI state: the hover
highlight and the map focus request.

**Tech Stack:** Next.js 16 static export, React 19, TypeScript, Tailwind v4, shadcn (Base UI variant),
react-leaflet 5, TanStack Query 5, next-themes, `@fontsource/barlow`, `@fontsource/jetbrains-mono`, Vitest +
Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-operator-ui-redesign-design.md` (decisions 1–13 and the token
table). Mockups: https://claude.ai/artifact/U1hb64m49bScxcNmT5UKu8.

## Global Constraints

- Frontend only: no change under `backend/`, no API or type change in `lib/api/*` that the backend doesn't send.
- Fully offline: no CDN, remote font or tile URL at build or run time. `next/font/google` is forbidden.
- `"use client"` only in `components/providers.tsx` and `components/screen/operator-screen-loader.tsx` (shadcn
  primitives keep theirs).
- UI primitives come from the shadcn CLI (`npx shadcn@latest add …`, Base UI variant, `render` prop), never
  hand-written.
- All copy in `lib/messages.ts`; components never hard-code user-facing strings.
- Times in site timezone with offset via `formatSiteTime`; durations via `formatDuration`; "now" is the picture
  clock (`live.data.at_ms`), never `Date.now()` (a counter is fine for nonces).
- Colour only for meaning: `alarm` (red), `caution` (amber), `review` (blue), `ok` (green). Everything else uses
  `fg`, `fg-muted`, `line`, `zone`, `object`.
- Tokens: the 16 names in the spec's table, same set in `:root` and `.dark`, values copied verbatim.
- Files kebab-case, named exports, one feature folder per feature (`components/<feature>/`).
- Run from `frontend/`: single test `npx vitest run <file>`; all checks from the repo root `make check`.

## Review Focus

1. **Alarm list refetched on reconnect** (new array, same ids, maybe new alarms): numbers must not change; new
   alarms get the next numbers. Test in Task 3 (`keeps numbers across a refetch`).
2. **Next up alarm that closed before anyone acknowledged it** (left, lost, interrupted): the card must show the
   close reason and time, not a running duration, and still acknowledge. Test in Task 4.
3. **Four or more alarms open at once** on the timeline: at most three lanes, the fourth shares the third, bar
   height unchanged. Test in Task 7 (`puts a span with no free lane in the third`).
4. **An alarm whose object is not in the picture on screen** (lost, or not yet there at T in review): no pin, row
   hover does not throw, Show on map flies to the alarm's own lat/lon. Test in Task 6.
5. **No live picture yet, or the connection is down:** the sensors pill must not say "0 of 0 ok" nor stay amber
   on stale states. Test in Task 2.

---

### Task 1: Tokens, fonts and the theme provider

**Files:**
- Modify: `frontend/package.json` (via npm), `frontend/src/styles/globals.css`, `frontend/src/components/providers.tsx`, `frontend/src/app/layout.tsx`
- Test: `frontend/src/styles/tokens.test.ts`

**Interfaces:**
- Produces: Tailwind colours `bg-bg`, `bg-surface`, `bg-raised`, `border-line`, `text-fg`, `text-fg-muted`, `bg-map`,
  `text-zone`, `text-object`, `bg-alarm`, `text-alarm-text`, `text-on-alarm`, `bg-ok`, `bg-caution`, `bg-review`
  (and every other utility on those names); CSS variables `--bg` … `--review`, `--map-grid`; `font-sans` = Barlow,
  `font-mono` = JetBrains Mono; `<ThemeProvider>` mounted in `Providers` so `useTheme()` works everywhere.

- [ ] **Step 1: Write the failing test** — `src/styles/tokens.test.ts`

```ts
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const css = readFileSync("src/styles/globals.css", "utf8")
const block = (selector: string) => css.split(`${selector} {`)[1].split("}")[0]
const names = (body: string) => [...body.matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort()
const TOKENS = ["bg", "surface", "raised", "line", "fg", "fg-muted", "map", "map-grid", "zone", "object",
  "alarm", "alarm-text", "on-alarm", "ok", "caution", "review"]

it("defines the same variables for light and dark", () => {
  expect(names(block(":root"))).toEqual(names(block(".dark")))
})

it("defines every design token in both themes", () => {
  for (const sel of [":root", ".dark"]) expect(names(block(sel))).toEqual(expect.arrayContaining(TOKENS))
})

it("loads no font from the network", () => {
  expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\//)
})
```

- [ ] **Step 2: Run it** — `npx vitest run src/styles/tokens.test.ts` → FAIL (`.dark` lacks `bg`, …).

- [ ] **Step 3: Install fonts** — `npm install @fontsource/barlow @fontsource/jetbrains-mono` (in `frontend/`).

- [ ] **Step 4: Rewrite the variables in `globals.css`**
  - Top of file, after the existing `@import`s: `@import "@fontsource/barlow/{400,500,600,700}.css"` and
    `@import "@fontsource/jetbrains-mono/{400,500,600}.css"` (one `@import` line per weight).
  - `:root` and `.dark`: the 16 tokens with the spec table's light and dark values. Then the shadcn variables
    defined from them: `--background: var(--bg)`, `--foreground`/`--card-foreground`/`--popover-foreground`/
    `--secondary-foreground`/`--accent-foreground: var(--fg)`, `--card: var(--surface)`, `--popover`/`--secondary`/
    `--muted`/`--accent: var(--raised)`, `--primary: var(--fg)`, `--primary-foreground: var(--bg)`,
    `--muted-foreground: var(--fg-muted)`, `--destructive: var(--alarm)`, `--border`/`--input: var(--line)`,
    `--ring: var(--fg-muted)`, `--radius` unchanged. (Our secondary-text token is `fg-muted`, not `muted`, because
    shadcn's `muted` is a surface colour.)
  - Delete the `--chart-*` and `--sidebar-*` variables and their `@theme inline` lines (nothing under
    `src/components` uses them).
  - `@theme inline`: `--color-<token>: var(--<token>)` for each of the 16 tokens; `--font-sans: "Barlow", ui-sans-serif, system-ui, sans-serif`; `--font-mono: "JetBrains Mono", ui-monospace, monospace`.
  - `@layer base`: `body { @apply bg-bg text-fg text-[15px]; }`.

- [ ] **Step 5: Mount the theme provider**
  - `providers.tsx`: wrap the tree in `<ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>` from `next-themes` (outside `QueryProvider`).
  - `layout.tsx`: `<html lang="en" className="h-full" suppressHydrationWarning>` (next-themes sets the class before
    hydration).

- [ ] **Step 6: Run the test** — `npx vitest run src/styles/tokens.test.ts` → PASS.

- [ ] **Step 7: Check the export is offline** — from the repo root `make build`, then
  `grep -rl "fonts.googleapis\|fonts.gstatic" frontend/out || echo clean` → `clean`, and
  `ls frontend/out/_next/static/media/*.woff2 | head -3` lists Barlow/JetBrains files.

- [ ] **Step 8: Commit** — `git commit -m "feat(frontend): design tokens for dark and light, bundled fonts, theme provider"`

---

### Task 2: Top bar, theme menu and sensors pill

**Files:**
- Create: `src/components/screen/top-bar.tsx`, `src/components/theme/theme-menu.tsx`, `src/components/timeline/mode-chip.tsx`, `src/components/sensors/sensor-status.tsx`, `src/lib/highlight.ts`
- Create (shadcn CLI): `src/components/ui/dropdown-menu.tsx`, `src/components/ui/popover.tsx`
- Modify: `src/components/connection/connection-pill.tsx`, `src/lib/api/picture.ts`, `src/lib/messages.ts`, `src/lib/operator.ts`, `src/components/screen/operator-screen.tsx`
- Delete: `src/components/sensors/sensor-faults.tsx`, `src/components/sensors/sensor-faults.test.tsx`
- Test: `src/components/screen/top-bar.test.tsx`, `src/components/theme/theme-menu.test.tsx`, `src/components/sensors/sensor-status.test.tsx`, `src/lib/api/picture.test.tsx`, `src/components/connection/connection-pill.test.tsx`, `src/components/screen/operator-screen.test.tsx`

**Interfaces:**
- Consumes: Task 1 colour utilities; `useTheme()`.
- Produces:
  - `lib/highlight.ts`: `export type Highlight = { kind: "alarm" | "sensor"; id: string } | null`
  - `lib/api/picture.ts`: `sensorRows(picture: Picture | undefined): SensorHealth[]` — every sensor; not-ok first
    by `since_ms` then id, then ok by id. Replaces `sensorFaults` (delete it).
  - `lib/operator.ts`: `initials(name: string): string` — first letter of the first two words, upper case.
  - `<TopBar clock={ReactNode} connection={ReactNode} sensors={ReactNode} />`
  - `<ModeChip liveAtMs={number | null} reviewAtMs={number | null} timeZone={string | null} />`
  - `<ThemeMenu />`
  - `<SensorStatus rows={SensorHealth[]} atMs={number | null} timeZone={string} stale={boolean} onHighlight={(sensorId: string | null) => void} />`
  - `messages.theme = { label: "Theme", system: "Auto", systemLong: "Auto · follows system", dark: "Dark", light: "Light" }`;
    `messages.status.connected = "Feed connected"`; `messages.mode = { live: "Live", review: "Review" }`;
    `messages.sensors` gains `pill: (ok: number, total: number) => \`Sensors ${ok} of ${total} ok\``,
    `pillUnknown: "Sensors"`, `lastKnown: (time: string) => \`Last known · ${time}\``,
    `state: { ok: "OK", booting: "Booting", silent: "Silent" }`; drop `sensors.titleLive` and `sensors.heading`.

- [ ] **Step 1: Add the primitives** — `npx shadcn@latest add dropdown-menu popover` (in `frontend/`). Check the
  generated files use `@base-ui/react`, not Radix.

- [ ] **Step 2: Write the failing tests**

`src/lib/api/picture.test.tsx` (add):

```ts
it("lists every sensor, problems first (oldest first), then the ok ones by id", () => {
  const p = { at_ms: 1, oldest_at_ms: 0, objects: [], sensors: [
    { sensor: "tower-w", state: "ok", since_ms: 0 }, { sensor: "rf-2", state: "booting", since_ms: 20 },
    { sensor: "tower-e", state: "silent", since_ms: 10 }, { sensor: "rf-1", state: "ok", since_ms: 0 },
  ] } satisfies Picture
  expect(sensorRows(p).map((r) => r.sensor)).toEqual(["tower-e", "rf-2", "rf-1", "tower-w"])
  expect(sensorRows(undefined)).toEqual([])
})
```

`src/components/sensors/sensor-status.test.tsx`:

```tsx
it("says how many sensors are ok, in grey while all are", ...)      // rows all ok → text messages.sensors.pill(6, 6), button lacks class "text-caution"
it("turns amber and counts the ones that are not", ...)            // tower-e silent → pill(5, 6), has class "text-caution"
it("lists every sensor on click, problems first, with how long", ...) // click → popover rows in order tower-e, rf-2, rf-1…; "Silent", the duration text from formatDuration(since, atMs)
it("highlights a sensor while its row is hovered", ...)            // mouseEnter row → onHighlight("tower-e"); mouseLeave → onHighlight(null)
it("shows no count with no live picture", ...)                     // rows [] → text exactly "Sensors", not "0 of 0"
it("is grey and says last known while the connection is down", ...) // stale + a silent row → no "text-caution"; popover shows messages.sensors.lastKnown(time)
```

`src/components/theme/theme-menu.test.tsx` — `vi.mock("next-themes", () => ({ useTheme: vi.fn() }))`:

```tsx
it("shows the current choice and Auto for the system", ...) // theme "system" → trigger text "Auto"; theme "dark" → "Dark"
it("sets the theme from the menu", ...)                      // open, click radio item "Light" → setTheme("light")
```

`src/components/screen/top-bar.test.tsx`:

```tsx
it("puts the theme menu just before the user, and the user last", () => {
  render(<TopBar clock={<span>clock</span>} connection={<span>conn</span>} sensors={<span>sens</span>} />)
  const theme = screen.getByRole("button", { name: /theme/i })
  const user = screen.getByText(OPERATOR)
  expect(theme.compareDocumentPosition(user)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByRole("banner").lastElementChild).toContainElement(user)
})
it("shows the title, the three pills in order, and the user's initials", ...) // "Site picture" heading; clock < conn < sens; "AR"
```

`src/components/timeline/mode-chip.test.tsx`: live → "Live" + `formatSiteTime(live)`; review → "Review" +
`formatSiteTime(T)` with class `text-review`; no clock → "Live" only.

`connection-pill.test.tsx`: replace "red when unreachable" with "amber when unreachable" (`text-caution`), keep the
beat tests; connected text is `messages.status.connected`.

`operator-screen.test.tsx`: replace the `sensor states` block's queries: the block heading becomes the sensors
pill (`screen.getByRole("button", { name: /^Sensors/ })`); "names the sensors … oldest first" now opens the
popover and checks row order; "shows no sensor block while every sensor is ok" becomes "says 1 of 1 ok"; keep the
map-sensors assertions; "shows who is signed in" checks `getByText(OPERATOR)`.

- [ ] **Step 3: Run them** — `npx vitest run src/components src/lib` → the new tests FAIL.

- [ ] **Step 4: Implement**
  - `sensorRows`, `initials`, `Highlight` as in Interfaces.
  - `ThemeMenu`: DropdownMenu with a trigger Button (`variant="outline"`, `aria-label={messages.theme.label}`) showing
    the icon (lucide `SunMoon` / `Moon` / `Sun`) and the choice's short name, and a `DropdownMenuRadioGroup` with
    three items (`system`, `dark`, `light`) bound to `theme`/`setTheme`. Before mount `theme` is undefined: show
    `system`.
  - `ModeChip`: rounded pill; live = `bg-ok/15 text-ok` + dot + uppercase label + mono time; review =
    `bg-review/15 text-review`.
  - `ConnectionPill`: keep `connectionState` and the beat; connected = `text-fg-muted` with the `bg-ok` dot,
    connecting = `text-fg-muted`, unreachable = `border-caution/60 text-caution`, dot `bg-caution`.
  - `SensorStatus`: Popover trigger is the pill (`Button variant="outline"`, rounded-full); amber when any row is
    not ok and `!stale`. Content: title `messages.sensors.title` (or `lastKnown(formatSiteTime(atMs))` when stale),
    then one `<li>` per row with a 9 px marker (dashed caution = silent, solid caution = booting, muted = ok), id,
    `messages.sensors.state[state]`, and for non-ok `formatDuration(since_ms, atMs ?? since_ms)` with the
    `messages.sensors.since(...)` text as `title`. `onMouseEnter`/`onFocus` → `onHighlight(id)`,
    `onMouseLeave`/`onBlur` → `onHighlight(null)`.
  - `TopBar`: `<header>` flex row, `h-12 border-b border-line bg-surface px-4 gap-2.5`; `h1` uppercase
    `tracking-[0.14em] font-bold`; then `clock`, `connection`, `sensors`, spacer, `<ThemeMenu />`, a 1 px divider,
    initials avatar + `OPERATOR` (with `title={messages.operator.signedIn(OPERATOR)}`).
  - `OperatorScreen`: render `<TopBar clock={<ModeChip …/>} connection={<ConnectionPill …/>} sensors={<SensorStatus rows={sensorRows(live.data)} stale={problem !== null} …/>} />`;
    add `const [highlight, setHighlight] = useState<Highlight>(null)` (sensor hover sets `{ kind: "sensor", id }`);
    remove the sensor block from the aside; delete `SensorFaults`.

- [ ] **Step 5: Run** — `npx vitest run` → PASS; `make lint` (repo root) → clean.

- [ ] **Step 6: Commit** — `git commit -m "feat(frontend): trust bar with theme menu and sensors popover"`

---

### Task 3: Alarm labels, queue groups and alarm marks (pure)

**Files:**
- Modify: `src/lib/api/alarms.ts`
- Test: `src/lib/api/alarms.test.ts`

**Interfaces:**
- Produces:
  - `export type AlarmLabels = ReadonlyMap<string, number>` (alarm id → number)
  - `assignLabels(prev: AlarmLabels, alarms: Alarm[]): AlarmLabels` — returns `prev` itself when every id already
    has a number; otherwise a new map with the unseen ids numbered `max + 1, …` in `opened_at_ms` order (ties by
    id). Numbers are never reused or changed, also for alarms that left the list.
  - `useAlarmLabels(alarms: Alarm[] | undefined): AlarmLabels` — `useState` holding the map; during render
    `const next = assignLabels(labels, alarms ?? [])` and `if (next !== labels) setLabels(next)`; returns `next`.
  - `export type QueueGroups = { next: Alarm | null; waiting: Alarm[]; inHand: Alarm[]; closed: Alarm[] }`
  - `queueGroups(alarms: Alarm[], atMs: number | null): QueueGroups` — over `visibleAlarms(alarms, atMs)`:
    unacknowledged (open or closed) oldest-opened first → `next` is the first, `waiting` the rest; `inHand` =
    acknowledged and open, oldest first; `closed` = acknowledged and closed, newest `closed_at_ms` first.
  - `export type AlarmMark = { alarm: Alarm; look: AlarmLook }`; `alarmedObjects(alarms, atMs): Map<string, AlarmMark>`
    — same rule as today; for an object with several, an unacknowledged mark wins, then the oldest opened.
  - Delete `sortAlarms` once Task 4 no longer imports it (do it in Task 4).

- [ ] **Step 1: Write the failing tests** (add to `alarms.test.ts`; reuse its alarm fixture builder)

```ts
it("numbers alarms in the order they opened, the first time it sees them", () => {
  const labels = assignLabels(new Map(), [alarm("b", 20), alarm("a", 10)])
  expect([...labels]).toEqual([["a", 1], ["b", 2]])
})
it("keeps numbers across a refetch and gives new alarms the next ones", () => {
  const first = assignLabels(new Map(), [alarm("a", 10), alarm("b", 20)])
  expect(assignLabels(first, [alarm("b", 20), alarm("a", 10)])).toBe(first)   // same map: no re-render
  const next = assignLabels(first, [alarm("b", 20), alarm("c", 30)])          // "a" left the list
  expect([...next]).toEqual([["a", 1], ["b", 2], ["c", 3]])
})
it("groups the queue: oldest unacknowledged next, then waiting, in hand, closed newest first", () => {
  // u1 (unacked, closed, opened 10), u2 (unacked open 20), h (acked open 5), c1 (acked closed at 40), c2 (acked closed at 50)
  expect(queueGroups(list, at)).toEqual({ next: u1, waiting: [u2], inHand: [h], closed: [c2, c1] })
})
it("has no next alarm when every alarm is acknowledged", ...)          // next: null, waiting: []
it("marks an object with the alarm that needs acting on", ...)          // object with acked + unacked alarm → mark.alarm is the unacked one, look "unacknowledged"
```

Update the existing `alarmedObjects` tests to read `.look` from the map values.

- [ ] **Step 2: Run** — `npx vitest run src/lib/api/alarms.test.ts` → FAIL.

- [ ] **Step 3: Implement** the functions and types above in `alarms.ts`. Update the two `alarmedObjects` callers
  (`operator-screen.tsx`, `site-map.tsx`/`object-markers.tsx`) to the new value type with `mark.look`.

- [ ] **Step 4: Run** — `npx vitest run` → PASS; `npx tsc --noEmit` → clean.

- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): alarm numbers, queue groups and alarm marks"`

---

### Task 4: The alarm queue panel

**Files:**
- Create: `src/components/alarms/alarm-badge.tsx`, `src/components/alarms/next-up-card.tsx`, `src/components/alarms/queue-row.tsx`, `src/components/alarms/alarm-queue.tsx`, `src/components/alarms/use-acknowledge.ts`
- Create (shadcn CLI): `src/components/ui/tooltip.tsx`, `src/components/ui/collapsible.tsx`
- Delete: `src/components/alarms/alarm-list.tsx`, `src/components/alarms/alarm-row.tsx`, `src/components/alarms/alarm-list.test.tsx`
- Modify: `src/components/screen/operator-screen.tsx`, `src/components/screen/operator-screen-skeleton.tsx`, `src/lib/messages.ts`, `src/lib/api/alarms.ts` (drop `sortAlarms`)
- Test: `src/components/alarms/alarm-queue.test.tsx`, `src/components/alarms/next-up-card.test.tsx`, `src/components/screen/operator-screen.test.tsx`

**Interfaces:**
- Consumes: Task 3 `queueGroups`, `useAlarmLabels`, `AlarmLabels`; Task 2 `Highlight`.
- Produces:
  - `useAcknowledge(alarm: Alarm): { acknowledge: () => void; isPending: boolean }` — wraps `useAcknowledgeAlarm`
    with `OPERATOR` and the success toast (moved from `AlarmRow`).
  - `<AlarmBadge label={number} tone={"unacknowledged" | "acknowledged" | "closed"} size={"lg" | "sm"} />` — mono
    number in a disc; solid `bg-alarm text-on-alarm`, outline `border-alarm text-alarm-text`, closed
    `border-line text-fg-muted`; `aria-label={messages.alarms.label(n)}`.
  - `<NextUpCard alarm label zoneName timeZone atMs highlighted onHighlight={(id: string | null) => void} onShowOnMap={(alarm: Alarm) => void} />`
  - `<QueueRow alarm label zoneName timeZone atMs highlighted onHighlight />`
  - `<AlarmQueue groups={QueueGroups | undefined} site={Site | undefined} atMs={number | null} labels={AlarmLabels} highlightedAlarmId={string | null} onHighlight onShowOnMap />`
    — `groups` undefined while the alarms load (skeleton). The screen computes the groups once, because the map
    needs `groups.next` too (Task 6).
  - `messages.alarms` gains: `nextUp: "Next up"`, `nextUpHint: "oldest unacknowledged first"`,
    `waiting: (n: number) => \`Waiting · ${n}\``, `inHand: (n: number) => \`In hand · ${n}\``,
    `inHandEmpty: "Acknowledged alarms that are still open appear here."`,
    `closedGroup: (n: number) => \`Closed · ${n} in the last 15 min\``, `nothingToAck: "Nothing to acknowledge."`,
    `ack: "Ack"`, `showOnMap: "Show on map"`, `entered: (objectClass: string, time: string) => \`${objectClass} · entered ${time}\``,
    `seenBy: (sensors: string[]) => \`Seen by ${sensors.join(", ")}\``, `label: (n: number) => \`Alarm ${n}\``.
    Keep `acknowledge`, `acknowledged`, `closedAt`, `acknowledgedBy`, `none`; drop `open`, `closed`, `heading`,
    `where`, `titleLive` if unused after this task.

- [ ] **Step 1: Add the primitives** — `npx shadcn@latest add tooltip collapsible`.

- [ ] **Step 2: Write the failing tests** — move the useful cases from `alarm-list.test.tsx` (same mocks for
  `useAcknowledgeAlarm` and `sonner`) into:

`next-up-card.test.tsx`:

```tsx
it("shows the zone, class, entered time in site time and the duration to the picture clock", ...)
it("acknowledges as the signed-in operator and toasts", ...)            // click "Acknowledge" → mutate({ alarmId, operator: OPERATOR }); toast.success(messages.alarms.acknowledged)
it("shows the alarm on the map from its own button", ...)               // click button named messages.alarms.showOnMap → onShowOnMap(alarm)
it("highlights its pin while hovered or focused", ...)                  // mouseEnter article → onHighlight(alarm.id); mouseLeave → onHighlight(null)
it("shows a closed, unacknowledged alarm's reason and time, not a running duration", () => {
  // alarm closed_at_ms = opened + 22 s, close_reason "left", atMs = opened + 300 s
  // → text messages.alarms.closedAt("left", time(closed)); duration shown is formatDuration(opened, closed) ("22 s"), not "5 min 0 s"
  // → Acknowledge button still enabled
})
```

`alarm-queue.test.tsx`:

```tsx
it("shows a skeleton while the alarms load", ...)                      // groups undefined
it("says there is nothing to acknowledge, and no alarms at all", ...)  // [] → messages.alarms.nothingToAck and messages.alarms.none
it("puts the oldest unacknowledged alarm in the card and the rest under Waiting", ...) // headings nextUp, waiting(1); card contains zone of u1
it("lists acknowledged open alarms under In hand, without an Ack button", ...)
it("folds closed alarms, newest first, under one button", ...)          // button closedGroup(2); click → rows in order c2, c1
it("numbers rows with their labels", ...)                              // labels Map [[u1.id, 4], [u2.id, 5]] → badges "4", "5"
it("marks the highlighted row", ...)                                   // highlightedAlarmId = u2.id → its row has data-highlighted="true"
it("shows a zone missing from the site by its id", ...)
```

`operator-screen.test.tsx`: the empty-state test expects `messages.alarms.none`; add "shows the oldest
unacknowledged alarm as Next up"; the panel is the first column (aside precedes the map section in the DOM).

- [ ] **Step 3: Run** — `npx vitest run src/components/alarms src/components/screen` → FAIL.

- [ ] **Step 4: Implement**
  - `NextUpCard`: `<article>` `rounded-[10px] border border-alarm/55 bg-alarm/10 p-4.5`; header row = `AlarmBadge size="lg"`,
    zone name `text-[22px] font-semibold`, `entered(...)` muted with the time in `font-mono`, duration right-aligned
    `font-mono text-2xl font-semibold text-alarm-text` (closed: `closedAt` line instead of "unacknowledged");
    `seenBy` line; buttons: `Acknowledge` (flex-1, `h-11`, `bg-alarm text-on-alarm`) and an icon `Button`
    (`size-11`, lucide `LocateFixed`, `aria-label={messages.alarms.showOnMap}`) wrapped in a shadcn Tooltip.
    `onMouseEnter`/`onFocus` (capture on the article) → `onHighlight(alarm.id)`; leave/blur → `onHighlight(null)`.
  - `QueueRow`: one row, `AlarmBadge size="sm"` with tone from the alarm, zone name, `class · time` muted, duration
    mono, `Ack` button only while `ack === null`; acknowledged rows show `acknowledgedBy`; closed rows show
    `closedAt`. `data-highlighted` when highlighted (`ring-1 ring-alarm/60`). Same hover handlers.
  - `AlarmQueue`: renders the `groups` it is given; zone name lookup as `AlarmList` did; sections with uppercase
    `text-xs tracking-[0.1em]` headings; Closed group in a shadcn Collapsible, closed by default.
  - `OperatorScreen`: `const labels = useAlarmLabels(alarms.data)`;
    `const groups = alarms.data && queueGroups(alarms.data, live.data?.at_ms ?? null)`; layout `grid-cols-[26rem_1fr]` with the aside
    first (`border-r bg-surface`); pass `highlightedAlarmId={highlight?.kind === "alarm" ? highlight.id : null}`,
    `onHighlight={(id) => setHighlight(id ? { kind: "alarm", id } : null)}`, `onShowOnMap={() => {}}` (Task 6 replaces it). Skeleton: same columns, panel first.

- [ ] **Step 5: Run** — `npx vitest run` → PASS; `make lint` → clean.

- [ ] **Step 6: Commit** — `git commit -m "feat(frontend): alarm queue with Next up card"`

---

### Task 5: Map restyle — CSS-styled layers, grid, object shapes

**Files:**
- Modify: `src/lib/map-style.ts`, `src/components/map/site-map.tsx`, `src/components/map/zone-layer.tsx`, `src/components/map/sensor-markers.tsx`, `src/components/map/object-markers.tsx`, `src/styles/globals.css`
- Test: `src/components/map/sensor-markers.test.tsx`, `src/components/map/object-markers.test.tsx`

**Interfaces:**
- Consumes: Task 1 tokens; Task 2 `Highlight`; Task 3 `AlarmMark`.
- Produces (`lib/map-style.ts`):
  - `zoneStyle: PathOptions = { className: "map-zone", weight: 1.5 }`, `bufferStyle = { className: "map-buffer", weight: 1, dashArray: "6 4" }`
  - `sensorStyle(state: SensorHealth["state"], highlighted: boolean): PathOptions` →
    `{ className: \`map-sensor map-sensor--${state}${highlighted ? " map-sensor--highlighted" : ""}\`, weight: 2, dashArray: state === "silent" ? "3 3" : undefined }`
  - `objectIcon: Record<ObjectClass, DivIcon>` — module constants, `className: "map-object map-object--<class>"`,
    `html: ""`, `iconSize` 12 (bird 6), centred anchor.
  - Delete `mapBackground`, `sensorBootingStyle`, `sensorSilentStyle`, `objectStyle`, `objectRadius`.
- `SensorMarkers` gains `highlightedId: string | null`. `SiteMap` gains `highlight: Highlight` and wraps the
  `MapContainer` in `<div className={cn("site-map h-full", highlight?.kind === "alarm" && "has-highlight")}>`.

- [ ] **Step 1: Write the failing tests**
  - `sensor-markers.test.tsx`: the mock records `data-class={pathOptions.className}` and `key`-driven remounts.
    Cases: ok → class contains `map-sensor--ok`; booting → `map-sensor--booting`; silent → `map-sensor--silent`
    and dash `"3 3"`; `highlightedId="tower-e"` → class contains `map-sensor--highlighted`; label text unchanged
    (`messages.map.sensor`). Drop the colour assertions.
  - `object-markers.test.tsx`: mock `Marker` as `<div data-testid="marker" data-icon={props.icon.options.className}>`.
    Cases: a drone without alarm → `map-object map-object--drone`; person → `map-object--person`; the tooltip text
    unchanged. (Alarmed objects are Task 6; keep one test asserting an alarmed object is not drawn as a plain
    object marker.)

- [ ] **Step 2: Run** — `npx vitest run src/components/map` → FAIL.

- [ ] **Step 3: Implement**
  - Sensors keyed by `${sensor.id}:${state}:${highlighted}` so a state change remounts the marker (this also
    retires the `dashArray: ""` workaround and its comment).
  - Objects without an alarm: `<Marker icon={objectIcon[object.object_class]} position=…>` with the same Tooltip.
  - CSS in `globals.css` (`@layer components`), all from tokens:
    - `.site-map .leaflet-container { background-color: var(--map); background-image: linear-gradient(var(--map-grid) 1px, transparent 1px), linear-gradient(90deg, var(--map-grid) 1px, transparent 1px); background-size: 50px 50px; font-family: var(--font-sans); }`
    - `.map-zone { stroke: var(--zone); fill: var(--zone); fill-opacity: .1 }`, `.map-buffer { stroke: var(--zone); fill: var(--zone); fill-opacity: .04 }`
    - `.map-sensor { stroke: var(--fg-muted); fill: var(--map); fill-opacity: 1 }`, `--booting`/`--silent` `stroke: var(--caution)`, `--highlighted { stroke-width: 4 }`
    - `.map-object` (12 px, `background: var(--object)`, round), `--drone` (rotate 45°, square), `--vehicle`
      (square), `--bird` (6 px, opacity .7), `--unknown` (transparent, `1.5px dashed var(--object)`);
      `.has-highlight .map-object { opacity: .35 }`
    - `.leaflet-tooltip` (bg `var(--surface)`, text `var(--fg)`, border `var(--line)`, no shadow; and its arrow
      colours), `.leaflet-bar a` (bg `var(--surface)`, text `var(--fg-muted)`, border `var(--line)`),
      `.leaflet-control-scale-line` (text and border `var(--fg-muted)`, transparent bg).

- [ ] **Step 4: Run** — `npx vitest run` → PASS. Then `make dev`, open http://localhost:3000, switch the theme
  menu between Dark and Light: zones, buffers, sensors, objects, tooltips, zoom and scale controls all change
  with no reload.

- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): themed map layers, grid ground, object shapes"`

---

### Task 6: Alarm pins, list ↔ map highlight, Show on map

**Files:**
- Create: `src/components/map/alarm-pin.tsx`, `src/components/map/map-focus.tsx`
- Modify: `src/lib/map-style.ts`, `src/components/map/object-markers.tsx`, `src/components/map/site-map.tsx`, `src/components/screen/operator-screen.tsx`, `src/styles/globals.css`, `src/lib/messages.ts`
- Test: `src/components/map/object-markers.test.tsx`, `src/components/map/map-focus.test.tsx`, `src/components/screen/operator-screen.test.tsx`

**Interfaces:**
- Consumes: Task 3 `AlarmMark`, `AlarmLabels`, `QueueGroups.next`; Task 2 `Highlight`; Task 4 `onShowOnMap`.
- Produces:
  - `alarmPinIcon(label: number, look: AlarmLook, ring: boolean): DivIcon` in `map-style.ts` — cached in a module
    `Map` by `${label}:${look}:${ring}` so the same inputs return the same object (react-leaflet only calls
    `setIcon` when the icon changes); `className: "alarm-pin alarm-pin--<look>"` (+ `alarm-pin--ring`), `html` =
    the number, size 26, centred.
  - `<AlarmPin object={PictureObject} mark={AlarmMark} label={number} showLabel={boolean} atMs={number | null} onHighlight={(alarmId: string | null) => void} />`
    — a `Marker` with `alarmPinIcon`, `zIndexOffset={1000}`, `eventHandlers={{ mouseover, mouseout }}` calling
    `onHighlight`. When `showLabel`: `<Tooltip key="label" permanent direction="top" offset={[0, -14]} className="alarm-label">`
    with `messages.alarms.pinLabel(object_class, formatDuration(opened_at_ms, atMs ?? last_seen_at_ms))`;
    otherwise `<Tooltip key="hover" direction="top">` with the same text.
  - `ObjectMarkers({ objects, alarmed, labels, nextAlarmId, highlightedAlarmId, atMs, onHighlight: (alarmId: string | null) => void })` — alarmed
    objects render `AlarmPin` (`showLabel` = it is the Next up alarm or the highlighted one; `ring` likewise).
  - `export type MapFocusRequest = { lat: number; lon: number; seq: number }`; `<MapFocus focus={MapFocusRequest | null} />`
    inside `MapContainer`: on a new `seq`, `map.flyTo([lat, lon], Math.max(map.getZoom(), FOCUS_ZOOM))`,
    `FOCUS_ZOOM = 18`.
  - `SiteMap` props become `{ site, objects, alarmed, labels, nextAlarmId, atMs, sensorStates, highlight, onHighlight: (h: Highlight) => void, focus }`.
  - `messages.alarms.pinLabel = (objectClass: string, duration: string) => \`${objectClass} ${duration}\``.

- [ ] **Step 1: Write the failing tests**
  - `object-markers.test.tsx` (mock `Marker` exposing `data-icon={icon.options.className}`, `data-html={icon.options.html}`,
    and calling `eventHandlers.mouseover` on `onMouseEnter`; mock `Tooltip` exposing `data-permanent`):
    - "draws an alarmed object as a numbered pin" → `alarm-pin alarm-pin--unacknowledged`, html `"4"`.
    - "shows the Next up pin's label above it, and the others' on hover only" → next pin tooltip
      `data-permanent="true"` with text `messages.alarms.pinLabel("person", "10 s")`; the other `data-permanent` absent.
    - "rings and labels the highlighted pin" → `highlightedAlarmId` set → `alarm-pin--ring`, permanent tooltip.
    - "highlights the row from the pin" → `mouseEnter` the marker → `onHighlight(alarmId)`; `mouseLeave` → `null`.
  - `map-focus.test.tsx`: mock `useMap` returning `{ flyTo: vi.fn(), getZoom: () => 16 }`; render with
    `{ lat: 1, lon: 2, seq: 1 }` → `flyTo([1, 2], 18)`; rerender same `seq` → called once; `seq: 2` → twice.
  - `operator-screen.test.tsx` (extend the `SiteMap` mock to expose `highlight` and `focus` as text):
    - "highlights the pin while its row is hovered" → `mouseEnter` the Next up card → map mock shows `alarm:<id>`.
    - "flies to the object from Show on map" → object in the picture at (48.31, 11.91) → focus text `48.31,11.91`.
    - "flies to the alarm's own position when its object is not in the picture" → picture without the object →
      focus = alarm `lat`,`lon`; hovering its row does not throw.

- [ ] **Step 2: Run** — `npx vitest run src/components/map src/components/screen` → FAIL.

- [ ] **Step 3: Implement** the interfaces above. In `OperatorScreen`: `nextAlarmId = groups?.next?.id ?? null`,
  `const [focus, setFocus] = useState<MapFocusRequest | null>(null)`, and
  `onShowOnMap = (alarm) => { const o = shown?.objects.find((x) => x.id === alarm.object_id); setFocus({ lat: o?.lat ?? alarm.lat, lon: o?.lon ?? alarm.lon, seq: (focus?.seq ?? 0) + 1 }) }`.
  CSS: `.alarm-pin` (26 px disc, mono 13 px 600, `box-shadow: 0 0 0 3px var(--map)`), `--unacknowledged`
  (`background: var(--alarm); color: var(--on-alarm)`), `--acknowledged` (`background: var(--map); border: 2px solid var(--alarm); color: var(--alarm-text)`),
  `--ring` (`outline: 2px solid color-mix(in oklab, var(--alarm) 50%, transparent); outline-offset: 10px`);
  `.leaflet-tooltip.alarm-label` (`background: var(--alarm); color: var(--on-alarm); border: 0; font-weight: 700`,
  arrow `border-top-color: var(--alarm)`).

- [ ] **Step 4: Run** — `npx vitest run` → PASS; `make lint` → clean.

- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): numbered alarm pins linked to the queue, show on map"`

---

### Task 7: Timeline spans, review and degraded styling

**Files:**
- Modify: `src/lib/api/alarms.ts`, `src/components/timeline/timeline-bar.tsx`, `src/components/timeline/review-bar.tsx`, `src/components/connection/connection-banner.tsx`, `src/components/screen/operator-screen.tsx`, `src/lib/messages.ts`, `src/styles/globals.css`
- Test: `src/lib/api/alarms.test.ts`, `src/components/timeline/timeline-bar.test.tsx`, `src/components/timeline/review-bar.test.tsx`, `src/components/screen/operator-screen.test.tsx`

**Interfaces:**
- Consumes: Task 3 `AlarmLabels`; `TimelineRange` from `picture.ts`.
- Produces:
  - `export type AlarmSpan = { alarmId: string; label: number; startMs: number; endMs: number; open: boolean; lane: 0 | 1 | 2 }`
  - `alarmSpans(alarms: Alarm[], range: TimelineRange, labels: AlarmLabels): AlarmSpan[]`
  - `TimelineBar` gains `spans: AlarmSpan[]`; its right end becomes a `Live` button calling `onReview(null)`.
  - `messages.timeline.live = "Live"` (the time now lives in the mode pill).

- [ ] **Step 1: Write the failing tests**

`alarms.test.ts`:

```ts
const range = { fromMs: 0, toMs: 100_000 }
it("clips spans to the range and runs open ones to its end", ...)   // opened -5 s closed 10 s → start 0, end 10 000; open at 90 s → end 100 000, open true
it("leaves out alarms that ended before the range or have no number", ...)
it("reuses a lane once its last span has ended", ...)                // a [0,10s], b [20s,30s] → both lane 0
it("puts overlapping spans in the next free lane", ...)              // a [0,50s], b [10s,60s] → lanes 0, 1
it("puts a span with no free lane in the third", () => {
  // four alarms all open from 10–40 s → lanes [0, 1, 2, 2]
})
```

Lane packing, the one algorithm the signature leaves open:

```ts
const ends = [-Infinity, -Infinity, -Infinity]
for (const s of sortedByStartThenLabel) {
  const free = ends.findIndex((end) => end <= s.startMs)
  s.lane = (free === -1 ? 2 : free) as 0 | 1 | 2
  ends[s.lane] = Math.max(ends[s.lane], s.endMs)
}
```

`timeline-bar.test.tsx`: "draws each alarm span in its lane with its number" (two spans → two
`[data-testid="alarm-span"]` with `data-lane` 0/1 and text "4"/"5"); "draws no spans with no range"; "goes back to
live from the Live button" (in review → click `messages.timeline.live` → `onReview(null)`); update the old "labels
both ends" test: right end is the Live button now.

`review-bar.test.tsx`: keep the text cases; the container has class `border-review`.

`operator-screen.test.tsx`: "frames the map in blue in review" (`[data-testid="review-frame"]` has `border-review`);
"hatches the map while the connection banner shows" (`[data-testid="stale-hatch"]` present when reconnecting,
absent when live).

- [ ] **Step 2: Run** — `npx vitest run src/lib src/components/timeline src/components/screen` → FAIL.

- [ ] **Step 3: Implement**
  - `alarmSpans`: alarms with a label, `opened_at_ms <= range.toMs` and `(closed_at_ms ?? range.toMs) > range.fromMs`;
    `startMs = max(opened, fromMs)`, `endMs = min(closed ?? toMs, toMs)`, `open = closed_at_ms === null`; sort by
    `startMs` then `label`; lanes as above.
  - `TimelineBar`: an absolutely positioned strip above the slider (`h-5`); each span positioned with the same
    thumb-centre maths the label uses (`calc(6px + f * (100% - 12px))` for left and for right edge), lane 0 nearest
    the track, 4 px high, 2 px apart; open `bg-alarm`, closed `bg-fg-muted`; its number (mono 10 px) above the start.
    The screen computes `alarmSpans(alarms.data ?? NO_ALARMS, range, labels)` only when `range` is not null.
  - `ReviewBar`: `border-review bg-surface text-fg`, a `bg-review/15 text-review` "Review" tag; the Back to live
    button `bg-review text-bg`.
  - `ConnectionBanner`: `border-caution/60 bg-surface text-fg` with a caution icon instead of the destructive variant.
  - `OperatorScreen`: the review frame `border-review` (add `data-testid="review-frame"`); while `problem !== null`
    render `<div data-testid="stale-hatch" className="stale-hatch pointer-events-none absolute inset-0 z-[1050]" />`
    over the map; CSS `.stale-hatch { background: repeating-linear-gradient(135deg, transparent 0 10px, color-mix(in oklab, var(--caution) 8%, transparent) 10px 20px) }`.

- [ ] **Step 4: Run** — `npx vitest run` → PASS; `make check` (repo root) → lint, tests and build pass.

- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): alarm spans on the timeline, blue review, amber degraded state"`

---

### Task 8: Docs and screenshots

**Files:**
- Modify: `docs/frontend-patterns.md`, `docs/architecture.md` (Frontend section), `CLAUDE.md` (Current state, Frontend invariants), `docs/screenshots/*.png`

- [ ] **Step 1: Update the docs** so they match the code:
  - `frontend-patterns.md`: structure tree (new files, deleted `alarm-list`/`alarm-row`/`sensor-faults`, `theme/`,
    `lib/highlight.ts`); fonts now `@fontsource` CSS imports (replace the "system font stack" note); theming
    (`next-themes`, tokens in `globals.css`, Leaflet paths styled by CSS classes, not path colours); the
    "adjust state during render" pattern in `useAlarmLabels`.
  - `architecture.md` Frontend: sensor block → sensors pill + popover; alarm list → queue (Next up, Waiting, In
    hand, Closed) with session-stable numbers; map pins and highlight; timeline spans; review is blue.
  - `CLAUDE.md`: replace `SensorFaults`/alarm list mentions; add the theme and token invariant ("both themes define
    the same tokens; colour only for meaning").

- [ ] **Step 2: Retake the screenshots** — `make dev SPEED=10`, retake 04, 06–09, 12–18 in dark (same file names),
  plus `17-two-open-alarms-light.png` with the theme set to Light.

- [ ] **Step 3: Verify** — `make check` → pass.

- [ ] **Step 4: Commit** — `git commit -m "docs: operator UI redesign"`
