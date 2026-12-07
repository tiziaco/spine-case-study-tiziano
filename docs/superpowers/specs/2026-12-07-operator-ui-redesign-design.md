# Operator UI redesign — "Next Up" (direction B)

Canvas with the mockups: https://claude.ai/artifact/U1hb64m49bScxcNmT5UKu8 (boards "B · Next Up", "B · Next Up —
tokens and states", "B · Next Up — light"). Frontend only: no API, data or backend changes.

## Idea

Alarms are a work queue. The oldest unacknowledged alarm is a large **Next up** card; the others wait below. A top
bar answers "can I trust what I see?" in three pills. Colour is used only for meaning: red = an alarm to act on,
amber = degraded (connection, sensors), blue = looking at the past, green = live. Zones, sensors and objects with no
alarm stay neutral grey.

## Layout

```
┌ SITE PICTURE  [● LIVE 02:59:18 GMT+2] [Feed connected] [Sensors 6 of 6 ok]      [◐ Auto ▾] │ (AR) Alex Rivera ┐
├───────────────── 26rem ─────────┬──────────────────────────── map ───────────────────────────────────────────┤
│ NEXT UP                         │  grid texture, neutral zones, numbered red pins,                           │
│ ┌ (4) Restricted core    10 s ┐ │  label above the Next up pin ("Person 10 s")                                │
│ │ Person · entered 02:59:08   │ │                                                                             │
│ │ Seen by tower-e, …          │ │                                                                             │
│ │ [ Acknowledge ] [⌖]         │ │                                                                             │
│ WAITING · 1  (5) Fuel store … Ack                                                                             │
│ IN HAND · 0                     │                                                                             │
│ [Closed · 3 in the last 15 min ▾]                                                                             │
├─────────────────────────────────┴─────────────────────────────────────────────────────────────────────────────┤
│ 02:51:49  ─1──2──3────────────4═5  (alarm spans, ≤ 3 lanes)  ────────────────────────────────●  [● Live]      │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Decisions

1. **Top bar order:** title (uppercase, tracked) · mode pill (LIVE + live clock, or REVIEW + T) · connection pill ·
   sensors pill · spacer · theme menu · divider · user (initials + name) last.
2. **Theme menu:** a button showing the current choice (Auto / Dark / Light) that opens a menu with a radio group
   (shadcn DropdownMenu, Base UI). Default Auto = system. Stored by `next-themes` in `localStorage`.
3. **Sensors pill:** grey "Sensors N of M ok" when all ok, amber when any sensor is booting or silent. It never names
   sensors. Clicking opens a popover listing every sensor: problems first (oldest first), with state, since when
   and how long; then the ok ones, grey. Hovering a row highlights that sensor on the map. Booting and silent are
   both amber: silent is dashed, booting solid outline. With no live picture the pill says "Sensors" with no count.
   While the connection banner shows, the pill is grey and the popover says "Last known". Replaces the sensor
   block in the alarm panel.
4. **Queue groups:** Next up = oldest unacknowledged alarm (open or closed). Waiting = the other unacknowledged
   ones, oldest first. In hand = acknowledged and open. Closed = acknowledged and closed, newest first, folded by
   default. The 15-minute rule for closed + acknowledged alarms is unchanged.
5. **Next up card:** number badge, zone name (large), class and entered time, elapsed duration, sensors, a 44 px
   Acknowledge button and a 44 px icon button "Show on map". The card itself is not clickable (an Acknowledge
   button inside a clickable card invites misclicks). Show on map flies the map to the object. A closed but
   unacknowledged Next up shows its close reason and time instead of a running duration. No keyboard shortcut.
   (Amended: the card gains a Replay button and the sensors sentence becomes chips, see the
   [replay spec](2026-12-07-alarm-replay-and-sensors-design.md).)
6. **Alarm labels:** each alarm gets a number, assigned in this browser session in order of `opened_at_ms` the first
   time the alarm is seen, never reused or changed. Shown on the row badge, the map pin and the timeline span.
7. **Alarm ↔ map link:** hovering or focusing a row (or the card) highlights its pin (ring + label) and dims
   every other object; hovering a pin highlights its row.
   (Amended: the replayed alarm counts as highlighted when nothing is hovered, see the
   [replay spec](2026-12-07-alarm-replay-and-sensors-design.md).)
8. **Pins and labels:** an alarmed object is a numbered disc (solid red unacknowledged, red outline acknowledged).
   The Next up pin and a highlighted pin show a label just above the pin ("Person 10 s"), no leader line; other
   pins show their label on hover.
9. **Map:** neutral zones and buffers, a decorative 50 px grid texture (fixed, not metric; the scale bar gives
   distance), object class shown by shape (drone diamond, person disc, vehicle square, bird small dot, unknown
   dashed ring), all neutral grey unless alarmed.
10. **Timeline:** alarm spans (open → close, or → now) in at most 3 lanes of 4 px; a span that finds no free lane
    goes in the third. Fixed bar height. Open spans red, closed grey, numbers at each start. The right end is a
    "Live" button.
11. **Review:** blue. The mode pill turns REVIEW + T, the map gets a blue frame, the review bar is restyled blue.
    The queue and the sensors pill stay live.
    (Amended: review is also entered by Replay, see the [replay spec](2026-12-07-alarm-replay-and-sensors-design.md).)
12. **Degraded connection:** the connection pill turns amber; the banner stays over the map (amber); the map gets
    an amber hatch while the banner shows.
13. **Type:** Barlow (400/500/600/700) for text, base 15 px; JetBrains Mono (400/500/600) for times, durations and
    numbers. Both bundled from `@fontsource` packages: no network at build or run time.

## Tokens

Defined once per theme in `globals.css` (`:root` = light, `.dark` = dark), same names in both. Tints use Tailwind
opacity modifiers (`bg-alarm/10`), not extra tokens.

| Token | Dark | Light | Means |
|---|---|---|---|
| `bg` | `#0F1115` | `#F3F4F6` | page |
| `surface` | `#161920` | `#FFFFFF` | panels, bars |
| `raised` | `#1D2129` | `#F1F2F5` | rows, buttons, popovers |
| `line` | `#2A2F38` | `#DADDE3` | borders |
| `fg` | `#E6E8EC` | `#15181D` | text |
| `fg-muted` | `#959CA7` | `#59606B` | secondary text, healthy sensors |
| `map` | `#12151A` | `#ECEEF1` | map ground |
| `map-grid` | `rgb(140 160 185 / 0.06)` | `rgb(60 75 95 / 0.07)` | grid texture |
| `zone` | `#58606D` | `#8C95A2` | zone and buffer outline |
| `object` | `#8A929E` | `#6B7380` | object with no alarm |
| `alarm` | `#F2604E` | `#C8331F` | unacknowledged alarm |
| `alarm-text` | `#FF8A7C` | `#B42D1B` | alarm-coloured text on surfaces |
| `on-alarm` | `#1C0603` | `#FFFFFF` | text on an alarm fill |
| `ok` | `#3DBE8B` | `#13774F` | live, connected |
| `caution` | `#E8B44A` | `#9A6200` | degraded: connection, sensors |
| `review` | `#7FA4FF` | `#2F5BD3` | looking at the past |
