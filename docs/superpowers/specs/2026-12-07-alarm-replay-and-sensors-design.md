# Alarm replay and contributing sensors

Follow-up to the operator UI redesign ([spec](2026-12-07-operator-ui-redesign-design.md),
[plan](../plans/2026-12-07-operator-ui-redesign.md)), same branch (`ui-improvements`). One small backend change (a
field on the picture), the rest frontend.

Preview (approved): the redesign canvas, https://claude.ai/artifact/U1hb64m49bScxcNmT5UKu8, boards "Replay and
contributing sensors" (dark and light): the Next up card live and replaying, the queue row states, the map live
with lines and at T before the alarm opens. Sample data; positions illustrative.

## Intent

"Jump to the alarm, then see who saw it, second by second." Today an operator who wants to look at how an alarm
started has to drag the timeline thumb to roughly the right second and guess which grey dot is the object; nothing
says which sensors were on it at that moment. Three features that work together:

- **A. Replay from an alarm:** one click puts the map at the moment before the alarm's object entered the zone, and
  keeps that alarm selected while the operator scrubs.
- **B. "Seen by" chips** on the Next up card instead of the grey sentence.
- **C. Contributing sensors on the map:** dashed lines from the sensors detecting the selected or hovered alarm's
  object to the object, live and at T.

The candidate walks through this code in an interview: small, explainable pieces over breadth.

## Goals

- From any alarm (card or row) reach the start of its stay in one click.
- While scrubbing a replay, see at each second which sensors are reporting the object, on the map.
- On the Next up card, see at a glance which sensors saw the object during the stay, which are detecting it now, and
  which are down.
- The Show on map tooltip works and opens quickly; so do the new icon buttons' tooltips.

## Non-goals

- Chips on Waiting / In hand / Closed rows (only the Next up card has chips). Interactive chips (hovering a chip to
  highlight its sensor): the map already rings the detecting sensors of the map's alarm. Amber on chips.
- Chips in the review bar, or chips that change with T. In review, "who at T" is answered by the map only.
- Lines for every object, or for more than one alarm at a time.
- A way to clear the replay selection while staying in review (Back to live clears it; hovering another alarm
  overrides it for the hover).
- Replaying alarms older than the saved pictures (the backend keeps 900 s); no backend history change.
- Keyboard shortcuts.
- Clickable timeline spans (the Replay buttons cover it).

## Anti-goals

- A red object before its alarm exists: in review before `opened_at_ms`, nothing about the object is red.
- A line or "detecting" fill for a sensor that stopped reporting several seconds ago: second-by-second replay
  would then show the wrong answer.
- Geometry in the browser beyond drawing a line between two known points.
- A selection that leaks into live mode (lines for an alarm nobody points at).

## Facts this rests on (checked in the code)

- `opened_at_ms` is the **first** of the 3 consecutive checks inside (`backend/app/pipeline/alarms.py`, `_raise`
  uses `run.first_ms`), so it is within 1 s of entry; the alarm only *appears* ~2 s later. Opened − 3 s therefore
  shows ~3 s of approach before entry.
- `alarm.sensors` is a growing union over the stay (run sensors at open, merged at each check inside); never
  shrinks.
- A picture object's `sensors` = sensors with a live track on it; a track lives until 10 s silent
  (`track_timeout_s`). The position is fused from tracks updated in the last 3 s (`fusion_fresh_s`); the correlator
  already compares each track's `seen_ms` with that window (`correlate.py`, `_position`, and `fresh`).
- Saved pictures hold the same `LiveObject`s as the live one (`live.py`), so a new field reaches `/api/snapshot`,
  `/api/snapshot?at=` and the `tracks` event alike (`services/picture/service.py` builds all three).
- The highlight (`lib/highlight.ts`) is hover/focus-only: `useHighlightWhileActive` clears it on leave, blur and
  unmount. `Highlight` is one alarm *or* one sensor.
- `alarmedObjects` marks an object only from `opened_at_ms`; `.site-map.has-highlight .map-object` fades every
  non-pin object to 35 %.
- Base UI 1.9: a tooltip trigger's default `delay` is 600 ms; there is no `TooltipProvider` in the app.
  `components/ui/tooltip.tsx` already exports one (shadcn default `delay = 0`).
- `buttonVariants` has `disabled:pointer-events-none`: a disabled button gets no hover, so no tooltip.

## Approaches considered

**Where the replay selection lives** (decided: **(a)**).

- **(a) In the review state.** `reviewAtMs: number | null` becomes `review: { atMs: number; alarmId: string | null }
  | null`. A selection without review cannot exist; Back to live clears both in one call; dragging keeps the alarm.
  Touches every reader of `reviewAtMs`.
- (b) A separate `replayAlarmId` state. Smaller diff, but every way back to live (Live button, Back to live, thumb
  released at the right end) must remember to clear it; one forgotten path leaves lines in live.
- (c) A "pinned" flag on `Highlight`. Dropped: the hover hook clears the highlight on unmount, which fights a
  selection meant to outlive the pointer.

**Shape of "detecting now"** (decided: **`fresh_sensors`**).

- **`fresh_sensors: list[str]` added to each picture object**: the sensors with a track on the object updated in the
  last 3 s (`fusion_fresh_s`), sorted; a subset of `sensors`. Additive: no reader of `sensors` changes.
- Changing `sensors` to `[{id, fresh}]`: breaks the field and every reader for no gain.
- Using `sensors` as is (no backend change): a sensor stays "detecting" up to ~10 s after its last report.
  Rejected (anti-goal above).

## Decisions

### Shared: what the operator points at

1. **Review state** (approach (a)): `review: { atMs, alarmId } | null`, `null` = live. `alarmId` is the replayed
   alarm or `null` (review entered by dragging). The timeline's `onReview(atMs)` keeps the current `alarmId`;
   `onReview(null)` and Back to live go live and drop it. Replay sets both. `Highlight` (`lib/highlight.ts`) is
   unchanged: one alarm or one sensor, hover/focus only.
2. **The focused alarm** (decided: hover wins): `focusedAlarmId = (highlight?.kind === "alarm" ? highlight.id : null)
   ?? review?.alarmId ?? null`, a small pure function in the screen. It drives everything that today reads "the
   highlighted alarm": the row/card ring in the sidebar, the pin ring and label, the fading of other objects, and on
   top the lines (C) and the sensor rings. The ring means "the map is following this alarm", on both sides. Hovering a
   sensor in the popover leaves the alarm slot empty, so the focus falls back to the replayed alarm.
   **Pressed Replay button:** the replayed alarm's Replay button (card or row) shows as pressed (`aria-pressed`,
   neutral filled background), so "selected" stays distinguishable from "hovered" while another row is hovered.
3. **The focused object** = the object in the picture on screen whose `id` is the focused alarm's `object_id` (looked up
   in the alarm list). None when the alarm is not in the list or the object is not in the picture.

### A. Replay from an alarm

4. **Where:** a Replay icon button on the Next up card (between Acknowledge and Show on map, or after Show on map;
   builder's call on order) and on every queue row (next to Ack / in Ack's place on acknowledged rows). Rows
   themselves stay not clickable (misclicks next to Ack). Always visible (not revealed on hover): 44 px on the card;
   on rows a small muted ghost icon, so it does not compete with the red Ack. Timeline spans stay as today (not
   clickable).
   Icon: lucide `History` (my call). Tooltip "Replay"; accessible name "Replay alarm N".
5. **Where it jumps** (pure function, e.g. `replayStart(alarm, range): number | null` in `lib/api/alarms.ts`):
   - `null` (cannot replay) when `range` is `null` or `opened_at_ms < range.fromMs`.
   - otherwise `max(opened_at_ms − 3000, range.fromMs)`.
   `opened_at_ms` is a whole second, so T is too unless clamped to `fromMs` (also whole: saves are on whole
   seconds); round to the second anyway, like the slider.
6. **Disabled:** the button is disabled when `replayStart` is `null`, with a tooltip "No saved pictures from when
   it opened" (copy in `messages.ts`; true whether the alarm is past the 15 minutes kept or its pictures were lost in a
   backend restart, since saved pictures live in memory). Because `disabled:pointer-events-none` kills hover, use Base UI's
   `focusableWhenDisabled` plus a class override (or `aria-disabled` with a no-op click); builder's call, but the
   reason must show on hover and on keyboard focus.
7. **Replay while already reviewing** another or the same alarm: jumps to that alarm's start and selects it. The
   queue stays live in review (unchanged): Ack still works. Replay cannot race the slider: Base UI commits a keyboard move at once (no pending send), and a drag holds the pointer.
8. **Review bar** names the selection: "Replaying alarm N" next to the REVIEW tag, before the picture text.
   Back to live unchanged. Amended after the build: the picture text no longer starts with "Review · " (the tag says
   it once; the tag is inside the status region, so it is still announced), so the bar reads
   "REVIEW | Replaying alarm N · Picture from … · … ago".
9. **The focused object before / after its alarm** (kept on purpose): in either mode, when the focused object is not
    an alarm pin in the picture on screen (in review before `opened_at_ms`; live or review after `closed_at_ms`, e.g.
    a closed Next up whose object is still tracked), it keeps its grey class shape, is never faded, gets a neutral
    ring (the existing highlight ring look), and a permanent label "Alarm N". From `opened_at_ms` it is the red
    numbered pin, as today. If the object is a pin for a *different* alarm at T (one object, two zones), the ring
    and label still go on that object (it is the focused one). Why not rely on the lines alone: with no sensor
    reporting in the last 3 s there are no lines, and the object would be an unlabelled grey dot.

### B. Seen by chips (Next up card)

10. **Which chips:** one per sensor in `alarm.sensors`, in sensor id order (stable: chips never jump). Mono text like
    the map's sensor labels. Wrap onto a second line when needed (six chips do not fit one line in 26rem). Replaces
    `messages.alarms.seenBy`'s sentence; a "Seen by" caption stays (builder's call on its form). Display only: no
    hover, no focus, no click.
11. **Live:** a chip is **filled** (neutral, `fg` on `raised`/`line`; not a status colour) while its sensor is in the
    `fresh_sensors` of the alarm's object in the **live** picture; otherwise **outline, muted**. No amber on chips:
    a down sensor is already amber in the sensors pill and on the map. The state is in the chip's accessible name
    ("tower-e · detecting", "rf-1 · saw it").
12. **Review:** the same chips, plain (no fill): the whole stay's list. The card is part of the live queue; T is
    shown on the map only.
13. **The "entered" line** no longer wraps the time: the time span is `whitespace-nowrap` (and the line may truncate
    the class instead). Fixes the deferred wrap.

### C. Contributing sensors on the map

14. **Which alarm:** the focused alarm (decision 2). In live with nothing hovered: no lines. Never more than one alarm.
15. **What is drawn:** for each sensor in the focused object's `fresh_sensors` (picture on screen: live, or the saved
    one at T), a thin neutral dashed line from the sensor's site position (`site.sensors`) to the object's position.
    A new map layer component (e.g. `SensorLines`), drawn under the objects and above zones. Styled by a CSS class
    (`map-sensor-line`) reading a neutral token; width and dash in `map-style.ts`. Key = `${alarmId}:${sensorId}`:
    the class never changes, so the line's points update in place every second (`setLatLngs`).
16. **Sensor markers:** every sensor with a line gets the existing highlight ring, plus the popover row's hovered
    sensor. `SensorMarkers` takes a set of highlighted ids instead of one. A down sensor keeps its amber look under
    the ring (the class already combines state and highlighted). The marker key keeps holding the look.
17. **No focused object** (lost, closed and gone, not there yet at T, the alarm left the list): no lines, no rings
    from lines. The card's chips are unaffected.

### Backend: `fresh_sensors`

18. `LiveObject` gets `fresh_sensors: tuple[str, ...]`: sensors with a member track whose `at_ms − seen_ms ≤
    fresh_ms`, sorted. `fresh` becomes a property `bool(fresh_sensors)` (my call: the two can never disagree; it is
    equivalent to today's `at_ms − last_seen_ms ≤ fresh_ms`). `rf-2`'s ahead-running stamps count as fresh, as they
    already do for the position.
19. `PictureObjectOut.fresh_sensors: list[str]` and the TS `PictureObject.fresh_sensors: string[]` in the same commit
    (CLAUDE.md). Nothing is stored in SQLite; the alarm engine is unchanged.

### Tooltips

20. One `TooltipProvider` from `components/ui/tooltip.tsx` in `components/providers.tsx` (already `"use client"`),
    `delay={300}` (my call: fast enough for icon buttons, not flashing on a pass-over; adjacent tooltips then open
    instantly, Base UI's grouping). Verified in a real browser (dev server), light and dark: the Show on map, Replay
    and disabled-Replay tooltips open, sit above the card / row, are not clipped by the scrolling aside, and are not
    hidden behind the map (Leaflet panes reach z-index 1000).

## Copy (all in `lib/messages.ts`)

`alarms.replay` "Replay", `alarms.replayAlarm(n)` "Replay alarm n", `alarms.replayUnavailable` "No saved pictures
from when it opened", `alarms.seenByCaption` "Seen by", chip accessible names (`alarms.sensorChip(id, detecting)`: "· detecting" /
"· saw it"), `review.replaying(n)` "Replaying alarm n", `map.alarmTarget(n)` "Alarm n".
Exact wording is the builder's, within these meanings.

## Docs to update with the code

- `docs/architecture.md`: correlate stage (fresh sensors), `tracks` payload and `/api/snapshot` objects
  (`fresh_sensors`), Frontend section (Replay, chips, lines).
- `docs/frontend-patterns.md`: "Live and review mode" (review state shape, Replay), "Map" (sensor lines, the focused
  object), "Providers" (TooltipProvider), the Highlight shape.
- `DECISIONS.md`: a short entry "What 'detecting now' means" (3 s, the fusion window; why not the 10 s track life).
- The redesign spec: one-line notes on decisions 5 (card gains Replay; the sentence becomes chips), 7 (the replayed
  alarm counts as highlighted when nothing is hovered) and 11 (review is also entered by Replay), pointing here. Nothing else in it
  changes.
- `CLAUDE.md` "Current state": mention replay, chips and sensor lines.

## Left to the builder

Button order on the card; chip padding and caption form; exact copy; how the disabled tooltip is made reachable;
the line's token, width and dash; file names of new components.
