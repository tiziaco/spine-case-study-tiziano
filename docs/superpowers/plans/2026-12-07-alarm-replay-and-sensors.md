# Alarm Replay and Contributing Sensors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One click from an alarm replays it from 3 s before it opened, keeps it selected while the operator scrubs, and the map shows, second by second, which sensors are reporting its object; the Next up card lists who saw it as chips.

**Architecture:** The backend adds `fresh_sensors` (tracks updated in the last 3 s) to every picture object. The frontend turns `reviewAtMs` into `review: { atMs, alarmId } | null`, derives one *focused alarm* (hovered, else replayed) that drives the sidebar ring, the pin ring, the fading, a new `SensorLines` layer and the sensor rings, and adds Replay buttons, chips and a `TooltipProvider`.

**Tech Stack:** FastAPI + Pydantic (backend), pytest; Next.js static export, React, TanStack Query, react-leaflet, shadcn (Base UI), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-alarm-replay-and-sensors-design.md` (decisions numbered 1–20; "Dn" below). Preview: the "Replay and contributing sensors" boards on https://claude.ai/artifact/U1hb64m49bScxcNmT5UKu8.

## Global Constraints

- `"use client"` only in `components/providers.tsx` and `components/screen/operator-screen-loader.tsx`.
- UI primitives from shadcn Base UI (`components/ui/`, `render` prop, not `asChild`); the existing `tooltip.tsx` and `button.tsx` suffice: add none.
- All copy in `lib/messages.ts`; server text never reaches the UI.
- Colour only for meaning: `alarm` red, `caution` amber, `review` blue, `ok` green; chips, lines, the pressed button and the focused-object ring are neutral.
- Leaflet layers styled by CSS classes in `globals.css` (unlayered, under `.site-map`), never path colours; a changed class is a new layer (key).
- No geometry in the browser beyond a straight line between two known points.
- "Now" is the picture clock (`live.at_ms`), never `Date.now()`.
- TS types mirror Pydantic schemas field for field (snake_case), changed in the same commit.
- Components use the `lib/api` hooks, never `fetch`/`EventSource`.
- Do not modify `replay_server.py` or anything in `data/`.
- Commands: backend `cd backend && uv run pytest …`; frontend `cd frontend && npx vitest run <file>`; all `make check`.

## Review Focus

1. **An alarm that opened 0–3 s after the timeline's left end** replays from the left end, not disabled; one that opened *before* the left end is disabled, and its reason ("Older than the 15 minutes kept") shows on hover and on keyboard focus. → Task 2 (`replayStart`), Task 4 (button).
2. **A keyboard move on the slider, then Replay within 150 ms**: Replay cannot race the slider: Base UI commits a keyboard move at once (no pending send), and a drag holds the pointer. → Task 3 (`timeline-bar-keyboard.test.tsx`).
3. **Hover vs. replay**: while replaying alarm A, hovering alarm B's row moves the ring, lines and sensor rings to B and back to A on leave; hovering a sensor in the popover keeps A's lines. → Task 2 (`focusedAlarmId`), Task 6 (screen).
4. **The focused object is not in the picture on screen** (not created yet at T, lost, alarm left the list): no lines, no extra sensor rings, no error; the card's chips still list `alarm.sensors`. An object that is a pin for a *different* alarm still gets the ring and label. → Task 6, Task 7.
5. **Leaving review by every path** (Back to live, the Live button, a thumb released at the right end) clears the selection: no pressed Replay, no ring without hover, no lines in live. → Task 3, Task 4.

---

### Task 1: `fresh_sensors` on every picture object (backend + TS type)

**Files:**
- Modify: `backend/app/pipeline/correlate.py` (`LiveObject`, `Correlator.objects`)
- Modify: `backend/app/schemas/picture.py` (`PictureObjectOut`)
- Modify: `frontend/src/lib/api/picture.ts` (`PictureObject`)
- Modify: every frontend test fixture that builds a `PictureObject` (`npx tsc --noEmit` lists them)
- Test: `backend/tests/test_correlate.py`, `backend/tests/test_snapshot.py`
- Docs: `docs/architecture.md` (stage 7 row, `tracks` payload, `/api/snapshot` objects), `DECISIONS.md`

**Interfaces:**
- Produces: `LiveObject.fresh_sensors: tuple[str, ...]` (sorted, subset of `sensors`); `LiveObject.fresh` becomes a `@property` returning `bool(self.fresh_sensors)`. JSON/TS: `PictureObject.fresh_sensors: string[]` — "sensors with a track on the object updated in the last 3 s".

- [ ] **Step 1: Write the failing tests** in `test_correlate.py`

```python
def test_fresh_sensors_are_the_sensors_updated_in_the_last_3_s() -> None:
    c, tracks = correlator(), []
    add(c, tracks, track("tower-n", P, seen_ms=T0))
    add(c, tracks, track("tower-e", P, seen_ms=T0 + 2000))
    [at_3_s] = c.objects(tracks, T0 + 3000)
    [at_4_s] = c.objects(tracks, T0 + 4000)
    [at_6_s] = c.objects(tracks, T0 + 6000)
    assert at_3_s.fresh_sensors == ("tower-e", "tower-n")  # 3 s exactly still counts
    assert (at_4_s.fresh_sensors, at_4_s.sensors) == (("tower-e",), ("tower-e", "tower-n"))
    assert (at_6_s.fresh_sensors, at_6_s.fresh) == ((), False)

def test_a_track_stamped_ahead_of_the_clock_is_fresh() -> None:  # rf-2 runs ahead
    c, tracks = correlator(), []
    add(c, tracks, track("rf-2", P, seen_ms=T0 + 3000))
    [obj] = c.objects(tracks, T0)
    assert obj.fresh_sensors == ("rf-2",) and obj.fresh
```

Use the file's existing `track(...)` helper with whatever position/class arguments make the second track join the first object (same class, within the gate, different sensor). In `test_snapshot.py`, add `"fresh_sensors": ["tower-s"]` to the expected object in `test_snapshot_returns_the_live_picture`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend && uv run pytest tests/test_correlate.py tests/test_snapshot.py -v`
Expected: FAIL (`LiveObject` has no `fresh_sensors`; snapshot body lacks the key).

- [ ] **Step 3: Implement**

In `Correlator.objects`, `fresh_sensors = tuple(sorted({t.sensor for t in members if at_ms - t.seen_ms <= self._fresh_ms}))`, the same rule `_position` uses; pass it to `LiveObject` in place of `fresh`. `fresh` becomes a property (the alarm engine reads `obj.fresh` unchanged). Add `fresh_sensors: list[str]  # sensors with a track on it updated in the last 3 s (fusion_fresh_s)` to `PictureObjectOut`, and `fresh_sensors: string[]` to the TS `PictureObject` with the same comment. Add `fresh_sensors` to every `PictureObject` literal in frontend tests (usually equal to `sensors`).

- [ ] **Step 4: Run to verify they pass**

Run: `cd backend && uv run pytest -q && cd ../frontend && npx tsc --noEmit && npx vitest run`
Expected: all pass, `tsc` clean.

- [ ] **Step 5: Docs.** `architecture.md`: stage 7 adds "`fresh_sensors`: the sensors among them updated in the last 3 s"; the `tracks` row's payload and the `/api/snapshot` description mention it. `DECISIONS.md`: a short entry "What 'detecting now' means": a sensor is detecting an object while one of its tracks on it was updated in the last 3 s, the window that fuses the position; not the 10 s track life, which would keep a sensor "detecting" up to ~10 s after its last report and blur a second-by-second replay.

- [ ] **Step 6: Commit**

```bash
git add backend/app/pipeline/correlate.py backend/app/schemas/picture.py backend/tests frontend/src docs/architecture.md DECISIONS.md
git commit -m "feat: fresh_sensors on every picture object"
```

---

### Task 2: Pure helpers: `Review`, `focusedAlarmId`, `replayStart`, `objectOf`

**Files:**
- Modify: `frontend/src/lib/highlight.ts`
- Modify: `frontend/src/lib/api/alarms.ts`
- Modify: `frontend/src/lib/api/picture.ts`
- Test: `frontend/src/lib/highlight.test.ts` (new), `frontend/src/lib/api/alarms.test.ts`, `frontend/src/lib/api/picture.test.tsx`

**Interfaces:**
- Consumes: `PictureObject.fresh_sensors` (Task 1).
- Produces:
  - `lib/highlight.ts`: `export type Review = { atMs: number; alarmId: string | null }` (D1); `export function focusedAlarmId(highlight: Highlight, review: Review | null): string | null` (D2: hovered alarm, else `review?.alarmId`, else null; a sensor highlight counts as no alarm).
  - `lib/api/alarms.ts`: `export const REPLAY_LEAD_MS = 3000`; `export function replayStart(alarm: Alarm, range: TimelineRange | null): number | null` (D5).
  - `lib/api/picture.ts`: `export function objectOf(alarm: Alarm | null | undefined, picture: Picture | undefined): PictureObject | null` — the object whose `id` is `alarm.object_id` (D3).

- [ ] **Step 1: Write the failing tests**

```ts
// highlight.test.ts
it("is the hovered alarm, else the replayed one, else none", () => {
  const review = { atMs: T, alarmId: "a1" }
  expect(focusedAlarmId({ kind: "alarm", id: "a2" }, review)).toBe("a2")
  expect(focusedAlarmId(null, review)).toBe("a1")
  expect(focusedAlarmId({ kind: "sensor", id: "rf-1" }, review)).toBe("a1")
  expect(focusedAlarmId(null, { atMs: T, alarmId: null })).toBeNull()
  expect(focusedAlarmId(null, null)).toBeNull()
})

// alarms.test.ts — range = { fromMs: T0, toMs: T0 + 900_000 }
it("replays from 3 s before the alarm opened", () =>
  expect(replayStart(alarmOpenedAt(T0 + 60_000), range)).toBe(T0 + 57_000))
it("starts at the left end when the 3 s lead falls before it", () =>
  expect(replayStart(alarmOpenedAt(T0 + 1_000), range)).toBe(T0))
it("replays an alarm that opened exactly at the left end", () =>
  expect(replayStart(alarmOpenedAt(T0), range)).toBe(T0))
it("cannot replay an alarm that opened before the left end, or with no range", () => {
  expect(replayStart(alarmOpenedAt(T0 - 1_000), range)).toBeNull()
  expect(replayStart(alarmOpenedAt(T0 + 60_000), null)).toBeNull()
})

// picture.test.tsx
it("finds the alarm's object in the picture, or none", () => {
  expect(objectOf(alarm({ object_id: "o1" }), picture([obj("o1"), obj("o2")]))?.id).toBe("o1")
  expect(objectOf(alarm({ object_id: "gone" }), picture([obj("o1")]))).toBeNull()
  expect(objectOf(null, picture([obj("o1")]))).toBeNull()
  expect(objectOf(alarm({ object_id: "o1" }), undefined)).toBeNull()
})
```

Build fixtures with the files' existing helpers.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/lib`
Expected: FAIL (functions not exported).

- [ ] **Step 3: Implement** the three functions and the type. `replayStart` returns `roundToSecond(Math.max(alarm.opened_at_ms - REPLAY_LEAD_MS, range.fromMs))` (`lib/time.ts`). Comment each with its decision's reason in one line (e.g. `opened_at_ms` is the first check inside, so 3 s before shows the approach).

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run src/lib`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib
git commit -m "feat(frontend): review state, focused alarm and replay start"
```

---

### Task 3: Review state holds the replayed alarm; review bar names it; the slider yields to an outside T

> **Amended (spec D7):** the `timeline-bar.tsx` change, the "drops a pending send" test and the `sent` ref below were
> superseded. Base UI commits a keyboard move at once, so Replay cannot race the slider. Task 3 instead added
> `timeline-bar-keyboard.test.tsx`, which pins that a keyboard move sends at once. The rest of this task is historical.

**Files:**
- Modify: `frontend/src/components/screen/operator-screen.tsx`
- Modify: `frontend/src/components/timeline/review-bar.tsx`
- Modify: `frontend/src/components/timeline/timeline-bar.tsx`
- Modify: `frontend/src/lib/messages.ts` (`review.replaying`)
- Test: `review-bar.test.tsx`, `timeline-bar.test.tsx`, `operator-screen.test.tsx`

**Interfaces:**
- Consumes: `Review` (Task 2).
- Produces: in the screen, `const [review, setReview] = useState<Review | null>(null)` and `const reviewAtMs = review?.atMs ?? null` (children keep their `reviewAtMs` props). The timeline's `onReview` becomes `(atMs) => setReview((prev) => (atMs === null ? null : { atMs, alarmId: prev?.alarmId ?? null }))`; Back to live is `setReview(null)`. `ReviewBar` gains `replayingLabel: number | null`. `messages.review.replaying(n: number)` → `"Replaying alarm ${n}"`.

- [ ] **Step 1: Write the failing tests**

```ts
// review-bar.test.tsx
it("names the replayed alarm before the picture", () => {
  show({ replayingLabel: 4 })   // existing helper, picture at T
  expect(screen.getByRole("status")).toHaveTextContent(
    `${messages.review.replaying(4)} · ${messages.review.at(time(T))}`)
})
it("names no alarm when review was entered by dragging", () => {
  show({ replayingLabel: null })
  expect(screen.getByRole("status")).not.toHaveTextContent(messages.review.replaying(4))
})

// timeline-bar.test.tsx
it("drops a pending send when T is set from outside", () => {
  // move the thumb (keyboard or onValueChange) → a send is pending
  // rerender with reviewAtMs = some other T (the screen's Replay)
  // advance 150 ms: onReview not called with the thumb's T
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/components/timeline`
Expected: FAIL.

- [ ] **Step 3: Implement.** `ReviewBar` puts `review.replaying(label)` first in `parts` when `replayingLabel !== null`. `TimelineBar` remembers the last T it sent (a ref); when `reviewAtMs` changes to a value it did not send, it clears the timer and forgets the moving thumb. The screen switches to `review` as in Interfaces and passes `replayingLabel={review?.alarmId ? (labels.get(review.alarmId) ?? null) : null}`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run src/components`
Expected: PASS, the existing screen tests included (they enter review by dragging, `alarmId` null).

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(frontend): review state carries the replayed alarm"
```

---

### Task 4: Replay buttons on the card and rows; the ring follows the focused alarm; tooltips

**Files:**
- Create: `frontend/src/components/alarms/replay-button.tsx`, `replay-button.test.tsx`
- Modify: `next-up-card.tsx`, `queue-row.tsx`, `alarm-queue.tsx`, `components/screen/operator-screen.tsx`, `components/providers.tsx`, `lib/messages.ts`
- Test: `alarm-queue.test.tsx`, `operator-screen.test.tsx`

**Interfaces:**
- Consumes: `replayStart`, `focusedAlarmId` (Task 2); `review`/`setReview` (Task 3).
- Produces:
  - `ReplayButton({ label: number; startMs: number | null; pressed: boolean; size: "lg" | "sm"; onReplay: () => void })` — lucide `History`; `aria-label={messages.alarms.replayAlarm(label)}`, `aria-pressed={pressed}`; tooltip `messages.alarms.replay`, or `messages.alarms.replayUnavailable` when `startMs === null` (then disabled, still focusable and hoverable: Base UI `focusableWhenDisabled` plus a class undoing `disabled:pointer-events-none`, or `aria-disabled` with a no-op click). `lg`: 44 px outline like Show on map; `sm`: ~30 px ghost, `text-fg-muted`. Pressed: neutral filled (`bg-line`, `border-fg-muted`, `text-fg`).
  - `NextUpCard` and `QueueRow` gain `replayStartMs: number | null`, `replaying: boolean`, `onReplay: (alarm: Alarm) => void`.
  - `AlarmQueue` gains `range: TimelineRange | null`, `replayingAlarmId: string | null`, `onReplay: (alarm: Alarm) => void`; computes `replayStart(alarm, range)` per alarm. The screen passes `highlightedAlarmId={focusedAlarmId(highlight, review)}` (D2: the ring follows the focused alarm) and `replayingAlarmId={review?.alarmId ?? null}`.
  - Screen: `replay(alarm)` sets `review` to `{ atMs: replayStart(alarm, range)!, alarmId: alarm.id }` when the start is not null.
  - Messages: `alarms.replay` "Replay", `alarms.replayAlarm(n)` "Replay alarm n", `alarms.replayUnavailable` "Older than the 15 minutes kept".
  - `providers.tsx`: wrap the children in `<TooltipProvider delay={300}>` (D20).

- [ ] **Step 1: Write the failing tests**

```ts
// replay-button.test.tsx
it("replays on click, named for its alarm", …)        // getByRole("button", { name: "Replay alarm 4" }); click → onReplay once
it("shows whether it is the replayed alarm", …)        // pressed → aria-pressed="true"; else "false"
it("cannot replay with no start, and says why on focus", …)
  // startMs null: click → onReplay not called; the button is focusable (focus() works, document.activeElement is it);
  // after focus, the tooltip text messages.alarms.replayUnavailable is in the document

// alarm-queue.test.tsx
it("offers Replay on the card and on every row, pressed only for the replayed alarm", …)
it("disables Replay for an alarm that opened before the timeline's left end", …)
it("rings the replayed alarm's row while nothing is hovered", …)   // highlightedAlarmId = replayed id → data-highlighted="true"

// operator-screen.test.tsx
it("replays the Next up alarm from 3 s before it opened", …)
  // click "Replay alarm 1" → the snapshot is read for opened_at_ms − 3000, the review bar says "Replaying alarm 1",
  // the button is pressed, the mode pill says REVIEW; Ack on the card still acknowledges
it("forgets the replayed alarm on Back to live, the Live button and a thumb released at the right end", …)
  // after each: no pressed Replay, no row with data-highlighted="true" while nothing is hovered
it("keeps the replayed alarm while the thumb moves", …)   // drag to another T → the review bar still names it
it("replays another alarm while reviewing: jumps to its start and selects it", …)   // D7
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/components/alarms src/components/screen`
Expected: FAIL.

- [ ] **Step 3: Implement** as in Interfaces. On the card, Replay goes between Acknowledge and Show on map (preview). On rows it sits before Ack, and alone on acknowledged rows. The rows themselves stay unclickable.

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(frontend): replay an alarm from the card or its row"
```

---

### Task 5: Seen by chips on the Next up card; the entered time no longer wraps

**Files:**
- Create: `frontend/src/components/alarms/seen-by-chips.tsx`
- Modify: `next-up-card.tsx`, `alarm-queue.tsx`, `components/screen/operator-screen.tsx`, `lib/messages.ts`
- Test: `next-up-card.test.tsx`

**Interfaces:**
- Consumes: `PictureObject.fresh_sensors` (Task 1), `objectOf` (Task 2).
- Produces:
  - `SeenByChips({ sensors: string[]; detecting: readonly string[] | null })`: one `<li>` per sensor, sorted by id (D10); `detecting === null` = review, plain chips, accessible name the id alone (D12); otherwise filled (`data-detecting="true"`, neutral) when in `detecting`, outline muted when not, with the accessible name `messages.alarms.sensorChip(id, detecting)` (D11). Display only: no handlers, no tab stop. Wraps.
  - `NextUpCard` gains `detecting: readonly string[] | null`; `AlarmQueue` gains `nextDetecting: readonly string[] | null`. The screen passes `review === null ? (objectOf(groups?.next, live.data)?.fresh_sensors ?? []) : null`, from the **live** picture.
  - Messages: `alarms.seenByCaption` "Seen by"; `alarms.sensorChip(id: string, detecting: boolean)` → `"${id} · detecting"` / `"${id} · saw it"`. Remove `alarms.seenBy` (only the card used it).

- [ ] **Step 1: Write the failing tests** (replace the `seenBy` assertion in the existing first test)

```ts
it("lists who saw it as chips in id order, filled while detecting now", () => {
  show({ alarm: { ...open, sensors: ["tower-n", "rf-1", "tower-e"] }, detecting: ["tower-e"] })
  const chips = within(screen.getByRole("list", { name: messages.alarms.seenByCaption })).getAllByRole("listitem")
  expect(chips.map((c) => c.textContent)).toEqual(["rf-1", "tower-e", "tower-n"])
  expect(screen.getByLabelText(messages.alarms.sensorChip("tower-e", true))).toHaveAttribute("data-detecting", "true")
  expect(screen.getByLabelText(messages.alarms.sensorChip("rf-1", false))).toHaveAttribute("data-detecting", "false")
})
it("shows plain chips in review", () => {
  show({ detecting: null })
  expect(screen.getByRole("list", { name: messages.alarms.seenByCaption }).querySelector('[data-detecting="true"]')).toBeNull()
  expect(screen.queryByLabelText(messages.alarms.sensorChip("tower-e", false))).toBeNull()
})
it("keeps the entered time on one line", () =>
  /* the time's span has class whitespace-nowrap */ …)
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/components/alarms/next-up-card.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** as in Interfaces (look: the preview's chips, mono 12 px, 24 px tall, filled `bg-line text-fg` with a small `fg` dot, outline `border-line text-fg-muted`).

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(frontend): seen-by chips on the Next up card"
```

---

### Task 6: Sensor lines and sensor rings for the focused alarm

**Files:**
- Create: `frontend/src/components/map/sensor-lines.tsx`, `sensor-lines.test.tsx`
- Modify: `site-map.tsx`, `sensor-markers.tsx`, `object-markers.tsx` (prop rename only), `lib/map-style.ts`, `styles/globals.css`, `components/screen/operator-screen.tsx`
- Test: `sensor-markers.test.tsx`, `operator-screen.test.tsx`

**Interfaces:**
- Consumes: `focusedAlarmId`, `objectOf` (Task 2); `review` (Task 3).
- Produces:
  - `map-style.ts`: `export const sensorLineStyle: PathOptions = { className: "map-sensor-line", weight: 1.5, dashArray: "5 4" }`. `globals.css`: `.site-map .map-sensor-line { stroke: var(--fg-muted); }`.
  - `SensorLines({ sensors: Sensor[]; object: PictureObject | null; alarmId: string | null })`: one react-leaflet `Polyline` per id in `object.fresh_sensors` that is in `sensors`, from the sensor to the object, style as its own props (not `pathOptions`), `key={`${alarmId}:${sensorId}`}`. Nothing when `object` or `alarmId` is null.
  - `SensorMarkers` prop `highlightedId: string | null` → `highlightedIds: readonly string[]`.
  - `SiteMap` props: `highlight: Highlight` → `focusedAlarmId: string | null`, `focusedObject: PictureObject | null`, `highlightedSensorId: string | null` (+ `onHighlight` as today). `has-highlight` when `focusedAlarmId !== null`; `SensorLines` after `ZoneLayer`; `SensorMarkers` gets `[...(focusedObject?.fresh_sensors ?? []), highlightedSensorId]` without nulls; `ObjectMarkers` gets `highlightedAlarmId={focusedAlarmId}`.
  - Screen: `const focusedId = focusedAlarmId(highlight, review)`, `const focusedObject = objectOf(alarms.data?.find((a) => a.id === focusedId), shown)`, from the picture **on screen** (D15).

- [ ] **Step 1: Write the failing tests**

```ts
// sensor-lines.test.tsx (render inside a MapContainer like the other map tests)
it("draws one dashed line per sensor detecting the object, from the sensor to the object", …)
  // object.fresh_sensors ["tower-e","rf-1"] → two paths with class map-sensor-line
it("draws nothing with no object", …)
it("skips a sensor the site does not know", …)

// sensor-markers.test.tsx
it("marks every highlighted sensor", …)   // highlightedIds ["tower-e","rf-1"] → both map-sensor--highlighted; a booting one keeps map-sensor--booting too

// operator-screen.test.tsx
it("draws lines to the hovered alarm's object from the sensors detecting it", …)
it("draws no lines in live with nothing hovered", …)
it("follows the hovered alarm while replaying another, and goes back on leave", …)
it("keeps the replayed alarm's lines while a sensor is hovered in the popover", …)
it("draws no lines when the replayed alarm's object is not in the picture at T", …)
it("draws the lines from the picture at T in review", …)   // fresh_sensors differ between the live and the saved picture
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/components/map src/components/screen`
Expected: FAIL.

- [ ] **Step 3: Implement** as in Interfaces.

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(frontend): lines from the detecting sensors to the focused alarm"
```

---

### Task 7: The focused object before and after its alarm

**Files:**
- Modify: `frontend/src/components/map/object-markers.tsx`, `site-map.tsx`, `lib/map-style.ts`, `styles/globals.css`, `lib/messages.ts`
- Test: `object-markers.test.tsx`

**Interfaces:**
- Consumes: `focusedObject`, `focusedAlarmId` in `SiteMap` (Task 6).
- Produces:
  - `ObjectMarkers` gains `focusedObjectId: string | null` and `focusedLabel: number | null` (the focused alarm's number; `SiteMap` reads it from `labels`).
  - `map-style.ts`: `export const focusedObjectIcon: Record<ObjectClass, DivIcon>`, class `map-object map-object--<class> map-object--focused` (constant per class, like `objectIcon`).
  - `globals.css`: the fade rule becomes `.site-map.has-highlight .map-object:not(.map-object--focused)`; `.site-map .map-object--focused` gets a neutral ring (an `outline` in `color-mix(in oklab, var(--fg) 70%, transparent)` with an offset, like `.alarm-pin--ring`).
  - `messages.map.alarmTarget(n)` → `"Alarm ${n}"`.
  - Behaviour (D9): the focused object with no mark → `focusedObjectIcon`, a permanent label `alarmTarget(focusedLabel)` (a keyed `Tooltip`, as `AlarmPin` does). The focused object pinned for another alarm → `AlarmPin` with `ring` and `showLabel`. Others unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
it("rings and labels the focused object before its alarm opens, and never fades it", …)
  // no mark for o1, focusedObjectId "o1", focusedLabel 4 → its element has map-object--focused, tooltip "Alarm 4", no alarm-pin
it("rings a focused object that is pinned for another alarm", …)
  // mark for o1 is alarm 5, focused alarm 4 on o1 → the pin has alarm-pin--ring and shows its label
it("draws objects as before with nothing focused", …)
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run src/components/map/object-markers.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** as in Interfaces.

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(frontend): mark the focused object outside its alarm"
```

---

### Task 8: Browser check, docs, full check

**Files:**
- Modify: `docs/frontend-patterns.md` ("Live and review mode", "Map", "Providers", the Highlight/focused alarm), `docs/architecture.md` (Frontend: alarm queue, map, timeline), `docs/superpowers/specs/2026-12-07-operator-ui-redesign-design.md` (one-line notes on decisions 5, 7, 11 pointing to the new spec; nothing else), `CLAUDE.md` ("Current state": replay, chips, sensor lines)

- [ ] **Step 1: Browser check** with `make dev` (SPEED=10 for alarms sooner) and Playwright or Chrome, dark and light:
  - Show on map, Replay and a disabled Replay open their tooltips after ~300 ms on hover and at once on keyboard focus, and the next icon's tooltip opens instantly. They sit above the card or row, aren't clipped by the scrolling aside, and aren't under the map.
  - Replay on the Next up card: the map jumps to 3 s before, the review bar names the alarm, and scrubbing forward shows lines appearing and moving with the object. Back to live clears it.
  - The card stays readable with three buttons and two lines of chips at 26rem.
  Fix what's wrong in the owning task's files. Note anything not verified in `DECISIONS.md` → "What I did not verify".

- [ ] **Step 2: Update the docs** listed above.

- [ ] **Step 3: Full check**

Run: `make check`
Expected: lint, tests and the static export build all pass.

- [ ] **Step 4: Commit**

```bash
git add docs CLAUDE.md DECISIONS.md
git commit -m "docs: alarm replay and contributing sensors"
```
