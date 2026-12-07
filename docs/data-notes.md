# Data notes

What the provided data actually contains, found by profiling it before writing any service code.
The analysis that produced these numbers is in [`notebooks/01-data-profiling.ipynb`](../notebooks/01-data-profiling.ipynb);
this file follows the same order (A. rows → B. site → C. sensors → D. zones).

Times are **seconds into the replay** (replay `ts` origin `1792889400000` ms = first heartbeat).

## Inputs

### `site.geojson`: three zones

| id | alarm classes | buffer | note |
|---|---|---|---|
| `restricted-core` | drone, person | 0 m | **Polygon with a hole** (inner ring, 83 × 83 m). The hole is *not* part of the zone. |
| `fuel-store` | drone, person | 0 m | |
| `north-approach` | drone | 75 m | Buffer must be applied in metres, so coordinates need projecting. |

### `sensors.json`: six sensors

- 4 thermal towers (`tower-n/e/s/w`): 1 Hz, PTP clock, report all classes with bearing/range,
  declared detection range per class (person 1000 m, vehicle 1200 m, drone 800 m, bird 500 m, unknown 700 m).
- 2 RF detectors (`rf-1`, `rf-2`): 2 Hz, drones only, ±15 m position.
  `rf-1` clock is GPS; **`rf-2` clock is "NTP (not verified on site)"**.

### `replay.txt`: the feed

64,434 lines: 60,856 detections and 3,575 status heartbeats.

| message | fields |
|---|---|
| tower detection | `msg_id, track_id, ts, lat, lon, class, bearing_deg, range_m, range_sigma_m, bearing_sigma_deg, rev` |
| RF detection | `msg_id, track_id, ts, lat, lon, class, pos_sigma_m, rssi` (no `rev`) |
| status | `sensor, ts, state` (every 2 s; states seen: `ok`, `booting`) |

`track_id` is **per sensor** (`N-0001`, `E-0001`, `RF-1-1`, …): the same object seen by four towers has four track IDs.

## A. Row-level issues

| # | Issue | Count | Implication |
|---|---|---|---|
| 1 | Truncated / unparseable JSON lines | 3 | Skip and count; never crash the consumer. |
| 2 | After its reboot (~450 s), **`rf-2` sends `ts` as float seconds, not integer ms** | 825 msgs | Normalise timestamp units. |
| 3 | Missing `lat` (2) or `lat: NaN` (1), always on one copy of a duplicated `msg_id` (see #5) | 3 | Validate coordinates. These broken copies also carry the only extreme latencies (−125 s, −88 s, +136 s). |
| 4 | **`lat` and `lon` swapped**: single frames in otherwise normal tracks, all four towers, all classes | 42 | Recomputing each tower position from its own bearing/range agrees to < 0.3 m once swapped back, so they can be **repaired, not dropped**. Left as is, an object jumps ~4,000 km for one frame. None would have alarmed (only one, a bird, lands in a zone). |
| 5 | Duplicate `msg_id` (re-delivered, median 2.7 s later) | 1,150 | Deduplicate by `msg_id`. Twice the broken copy (#3) arrives first, once the valid copy arrives first and a broken one 136 s later, so the rule is **keep the first *valid* copy** (neither first-wins nor last-wins). |
| 6 | `rev: 1` corrections: new `msg_id`, same track and `ts`, replacing an outlier position (e.g. range 961 m → 786 m) | 2 | Higher `rev` for the same (sensor, track, `ts`) supersedes the earlier one. |

Checked and fine: required fields are present apart from #3; bearings, ranges, sigmas and RSSI are in plausible
ranges; `class` has exactly five values (`person, vehicle, bird, unknown, drone`).

### The clean set

| step | rows |
|---|---|
| detections | 60,856 |
| drop rows without a position (#3) | 60,853 |
| swap lat/lon back (#4) | 60,853 |
| keep the first valid copy of each `msg_id` (#5) | 59,706 |
| keep the highest `rev` per (sensor, track, `ts`) (#6) | 59,704 |

## B. The site

On the map: towers surround `restricted-core`, RF detectors sit south of it. Vehicles are almost all on one road
along the southern edge, people walk straight paths mostly outside the zones, drones make straight passes through them.

## C. Sensor behaviour

| # | Issue | Count | Implication |
|---|---|---|---|
| 7 | Detections beyond the declared range for their class: people/vehicles/unknown by ≤ ~4 %, birds/drones by ≤ ~17 % | 1,018 of 57,536 tower detections | Declared ranges are nominal. Don't reject detections on range. |
| 8 | `rf-2` clock is **ahead** of the others: ~2 s measured against arrival, ~3 s measured against where the towers place the same drone (others agree) | all `rf-2` | Matches the "NTP not verified" note. Its detections are used. Its timestamps never move the picture clock. |
| 9 | Out-of-order delivery within a sensor. Arrival lags `ts` by 0.3–0.6 s for 99 % of first valid copies, and by under 1.2 s for all outside the `tower-s` backlog (#11, up to 8.4 s). Re-delivered duplicates (#5) come up to 10.3 s late. | ~25k reorderings | Order by `ts`, not arrival. A late message must not move a track backwards. |
| 10 | `rf-2` reboots at ~450 s (`booting`, 6 s gap), causing #2 | 1 | Handle a sensor restarting mid-stream. |
| 11 | `tower-s` sends nothing for 8 s (≈900–908 s), then delivers the backlog in a burst, heartbeats included and out of order | 1 | Liveness from any message, plus late-arrival handling. It keeps 15 of its 16 track ids. |
| 12 | `tower-e` silent ~45 s (≈1110–1155 s; heartbeats missing 1108–1156): no detections, **no heartbeats**. It returns with 12 new track ids, none of the old 12. | 1 | Need liveness. The 9 objects only it saw (6 people, 2 vehicles, 1 bird) leave the map and return as new objects. Every zone stays in nominal range of at least 2 other sensors, but "no alarm" in the open ground only it covers ≠ "nothing there". |
| 13 | **Track ID reuse**: `W-0101` is a person in `restricted-core` until ≈589 s, silent 51 s, then reappears **1.3 km away as a vehicle** | 1 | `track_id` is not unique over time. Expire silent tracks, or a reused ID inherits another object's history and open alarm. |

Checked and fine: per-track update rates match the declared `update_hz` exactly (1.0 s towers, 0.5 s RF).
`tower-n` reports no vehicles at all, but the closest vehicle any sensor sees is 1,290 m from it, beyond its
1,200 m vehicle range, so that is expected.

## D. Zone intrusions (ground truth by inspection)

Point-in-zone using shapely (holes respected, buffer applied in a local metric projection).
Every alarm-class intrusion is seen by **3–6 sensors simultaneously, each with its own track ID**, so
without correlation, one object produces 3–6 alarms.

| ≈ time (s) | zone | what | seen by | alarm (s) |
|---|---|---|---|---|
| 129–155 | restricted-core | drone | 4 towers + both RF | 131–153 |
| 299–322 | restricted-core | drone | 4 towers + both RF | 301–320 |
| 390–457 | restricted-core | person | 4 towers | 394–457 |
| 531–590 | restricted-core | person (tower-w's track is `W-0101`, see #13) | 4 towers | 538–600, lost |
| 545–651 | fuel-store | person | 3 towers | 555–648 |
| 674–699 | north-approach | drone | 3 towers, **no RF** | 676–700 |
| 809–831 | north-approach | drone | 3 towers, **no RF** | 810–829 |
| 950–968 | north-approach | drone | towers + RF, **mostly in the 75 m buffer only** | 950–967 |
| 1011–1089 | restricted-core | drone **hovering in the hole**; single sensors place it in the zone now and then | 4 towers + both RF | none |
| 1023–1045 | north-approach | drone grazing the buffer edge, one-frame hits | towers + `rf-1` (1 hit) | none |

The first column is the first and last hit by any single sensor. The system alarms on the fused object, checked
once per second, so an alarm's opened time is 0–10 s after the first hit. It raises 8 alarms for these 10 rows: the fused
position of the hovering drone stays in the hole, at least 16 m from the zone, and the fused grazing drone is never
inside the buffer. The 531 s person is lost while inside (last detection ≈590 s), so that alarm closes as "lost".

### Edge cases this exposes

Each one is decided. The reasons and numbers are in [`DECISIONS.md`](../DECISIONS.md).

- **Hole**: ignoring the inner ring produces a long false alarm at 1011–1089 s; respecting it produces
  in/out flicker at the boundary, so the alarm logic needs debounce/hysteresis. Decided: the hole is excluded, and the fused
  position never flickers into the zone.
- **Buffer**: the 950 s drone is only caught if the buffer is applied.
- **One-frame hits** (`N-0157`, `RF-1-4`, n=1): noise or a real brief intrusion? Trade-off between
  operator trust and a missed intrusion. Decided: an alarm opens after 3 consecutive seconds inside, each with a new detection.
- **Tower-only drones** (674 s, 809 s): no RF signature. Could be an RF-silent (autonomous) drone or
  birds misclassified. Three towers agree. Decided: they alarm, and the alarm lists the sensors that saw it.
- **`unknown` and `bird` traffic** crosses every zone repeatedly. No zone lists `unknown` in its alarm
  classes, so per the brief it does not alarm. Decided: no alarm. `unknown` would add 18 alarms in
  the 20 minutes, `bird` 42.
