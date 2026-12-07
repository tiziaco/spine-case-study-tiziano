# Architecture

Why these choices: [`DECISIONS.md`](../DECISIONS.md). What the data looks like: [`data-notes.md`](data-notes.md)
(issue numbers `#n` below refer to it).

**The picture**: everything known to be on site at a given moment (objects, alarms, sensor health). **The
picture clock** (`live.now_ms`) is the latest timestamp from the sensors whose clocks are trusted, never the wall
clock. `rf-2` is not trusted (#8): its detections are used, its timestamps never move the clock.

## Overview

```
┌──────────────────┐  NDJSON   ┌──────────────────────── backend (FastAPI, one process) ───────────────────────┐
│ replay_server.py │──/stream─▶│ ingest ─▶ clean ─▶ track store ─▶ correlate ─▶ zones ─▶ alarm engine        │
└──────────────────┘           │                                                  │         │                 │
                               │                                         saved pictures      SQLite           │
                               │                                           (900, RAM)    (alarms, acks)       │
                               │                                                  └────┬────┘                 │
                               │            broadcaster (SSE) · REST API · static files (exported UI)        │
                               └──────────────────────────────────────────────┬───────────────────────────────┘
                                                                              │ one origin:  /  and  /api/*
                                                                       ┌──────▼──────┐
                                                                       │   browser   │
                                                                       │ map · alarms│
                                                                       │ · timeline  │
                                                                       └─────────────┘
```

The browser talks to one origin, the backend: the exported UI and `/api` come from the same process, so there is
no CORS and no proxy between the browser and the SSE stream.

Backend: single asyncio process. The ingest task, the 1 Hz publisher and HTTP handlers share one event loop, so the
in-memory state needs no locks. Processing per message is cheap (prepared shapely geometries), well within
~50 msg/s and the `--speed 10` load test.

## Processing pipeline

Each stage is a pure function or a small class with no I/O, so it can be tested by feeding lines from `data/replay.txt`.

| # | Stage | Responsibility | Handles |
|---|---|---|---|
| 1 | **Ingest** | Stream `GET /stream`, split lines, reconnect with backoff. Missed data while disconnected is gone; a new connection starts a fresh picture (tracks, keys, clock) from its first line, so one that sends nothing keeps the last picture. The clock starts again once two trusted sensors agree within 60 s, so one broken sensor clock cannot start it. The saved pictures are kept, unless the feed started over: a clock that restarts more than 10 s (the track timeout) behind the newest save, as after a restart of the replay server, drops them. When the picture starts fresh (a new connection's first line, or process start), every alarm still open closes as "interrupted" at its last seen time, never before it opened. Object ids never repeat, across restarts too. | — |
| 2 | **Parse** | JSON decode; skip and count bad lines. Route `status` vs `detection`. | #1 |
| 3 | **Validate / normalise** | Drop rows without a valid position; swap `lat`/`lon` back when that puts the point on site (within 10 km of the sensors' mean position); convert `ts` to integer ms. | #2, #3, #4 |
| 4 | **Dedup** | Keep the first *valid* copy per `msg_id` (validation runs first). Bounded by a TTL. | #5 |
| 5 | **Revision** | Highest `rev` per `(sensor, track_id, ts)` wins. | #6 |
| 6 | **Track store** | Latest state per `(sensor, track_id)`, ordered by `ts`; a late message never moves a track backwards. A track with no detection for 10 s of picture clock expires, so a reused ID starts fresh. Expiry runs once per second, in the picture step, so a track ends 10–11 s after its last detection. | #9, #13 |
| 7 | **Correlate** | Group sensor tracks that see the same physical object into one **object**. A new track joins the nearest live object of the same class that has no track from that sensor, within 150 m (drone, bird) or 50 m (person, vehicle, unknown), and stays with it for life. Otherwise it starts a new object. Position: the tracks updated in the last 3 s, weighted by each detection's stated error. One sensor is enough. `fresh_sensors`: the sensors among them updated in the last 3 s. The object ends when its last track expires. | one object = 3–6 tracks |
| 8 | **Zones** | Point-in-zone for each object in a local metric CRS (UTM 32N), holes respected, buffers applied. | hole, buffer |
| 9 | **Alarm engine** | Once per second of picture clock, for each object whose class is in the zone's `alarm_classes`: open after 3 consecutive checks inside (opened time is the first; a check counts only on a detection newer than the last one counted, and a fresh check with nothing new neither counts nor restarts the count), close as "left" after 5 consecutive checks outside (closed time is the first), close as "lost" when the object ends with its last known position inside the zone (one last seen outside closes as "left"). Coming back after a close opens a new alarm. A second without a fresh position counts as neither inside nor outside: it restarts the count of 3 and does not add to the count of 5. | flicker, one-frame hits |
| — | **Sensor health** | Per sensor: `ok` or `booting` from its last heartbeat, `silent` after 5 s of picture clock with no message of any kind, measured by arrival. Checked in the 1 s step, before the picture is built. Every line that parses and names a sensor counts as a message, kept or not. A clock start (process start, feed reconnect) makes every sensor `ok`; after a reconnect that is a logged change for each sensor that was not. | #10, #11, #12 |

The rules in stages 6–9 and sensor health are decided. The numbers from the recording behind each one are in
`DECISIONS.md`.

Zone checks, alarm checks, the sensor-silence check and the picture save run in one step per second of picture clock, inside the pipeline.
Replay speed therefore does not change the result.

## State

| Data | Where | Lifetime |
|---|---|---|
| Current tracks, objects, sensor health | memory | live |
| Picture history | memory: one saved picture per second of picture clock (objects, sensor states) | last 900 pictures (15 min); dropped when the feed starts over |
| Dedup / revision keys | memory | TTL: 5 min of picture time |
| Alarms, acknowledgements | SQLite (WAL) | permanent |

A saved picture is what the system knew at that second. Data that arrives later never rewrites it.

SQLite schema (initial):

```sql
alarm(id, zone_id, object_id, object_class, opened_at_ms, last_seen_at_ms, closed_at_ms, close_reason, sensors, lat, lon)
ack(alarm_id PK → alarm.id, operator, acked_at, acked_at_ms)   -- one ack per alarm
```

`*_ms` columns are sensor time (epoch ms); `acked_at` is wall-clock UTC, the moment the operator acted.
`close_reason` is `left`, `lost` or `interrupted`. `sensors` lists every sensor that saw the object during the stay.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/site` | Zones (GeoJSON geometry, plus the buffered geometry or `null`), sensors, site timezone. Static: loaded once at startup. |
| GET | `/api/snapshot?at=<ts>` | The saved picture at or before `ts`, with its own `at_ms` (default: the live picture): `{at_ms, oldest_at_ms, objects, sensors}`, as the system knew them then; each object has `fresh_sensors`, the sensors updated in the 3 s up to `at_ms`. `oldest_at_ms` is the oldest saved picture, the timeline's left end. A `ts` before the oldest save returns the oldest (the browser learns the left end from the last `tracks` event, up to a tick late), and a `ts` in the future returns the newest; with nothing saved, `at_ms` is `null` and there are no objects. No alarm data: the browser marks an object at `T` from the alarm list, as alarmed when its alarm has `opened_at_ms ≤ T` and `closed_at_ms` is null or `> T`, and as acknowledged when `acked_at_ms ≤ T`; after a "left" close it stays marked until `acked_at_ms ≤ T`. Used on connect and by the timeline. `sensors` has one entry per sensor in `sensors.json`: id, state, since when. |
| GET | `/api/alarms` | Alarm list, each with its ack if any. A closed and acknowledged alarm leaves the list 15 minutes of picture clock after it closed. |
| POST | `/api/alarms/{id}/ack` | Body `{operator}`. Idempotent: the first ack wins; re-acking returns it. Returns the alarm. |
| GET | `/api/events` | SSE stream (below). |
| GET | `/api/health` | Sensor feed connection state, picture clock, data-quality counters (one per cleaning rule). The clock is `picture_at_ms`, to the millisecond; the snapshot's `at_ms` is the whole second the picture was built on, so the two differ by up to 1 s. |

SSE events:

| Event | When | Payload |
|---|---|---|
| `tracks` | every 1 s | picture clock `at_ms`, objects with position, class, contributing sensors, the fresh ones (`fresh_sensors`), last seen; sensor states |
| `alarm` | opened / updated / closed / acknowledged | full alarm record (a closed one carries its close reason) |

- `tracks` is a 1 Hz batch, not one event per raw detection (~50/s, with duplicates and corrections).
- All `alarm` events have one publisher, the 1 Hz ticker, which reads each changed alarm back from the database
  after commit. An ack therefore reaches the other screens within a second, and two writers can never publish
  the same alarm out of order.
- The ticker runs on the wall clock and only persists and publishes. It decides nothing: checks and picture saves
  follow the picture clock.

## Frontend

Next.js (App Router, static export) with React + TypeScript, Leaflet for the map, TanStack Query for server state.
The build produces plain files; the screen itself runs only in the browser.

- **Top bar:** "can I trust what I see?" in three pills: mode (LIVE and the live clock, or REVIEW and `T`),
  connection (*Feed connected*; amber *No new data* while the stale banner shows, amber when unreachable), sensors (*Sensors N of M ok*, amber while one is booting
  or silent). Then the theme menu (Auto / Dark / Light) and the signed-in operator.
- **Sensors popover:** the sensors pill opens a list of every sensor, problems first (oldest first) with state,
  since when and how long, then the ok ones. Hovering a row marks the sensor on the map. No acknowledgement: a
  sensor goes back to ok by itself. Always the live state; grey and "last known" while the connection banner shows.
- **Alarm queue** (left column): *Next up* is the oldest unacknowledged alarm, open or closed, as a large card with
  Acknowledge, Replay and Show on map, and "Seen by" chips (one per sensor of the alarm, filled while the sensor is
  detecting the object now); *Waiting* the other unacknowledged ones; *In hand* acknowledged and open; *Closed*
  acknowledged and closed, folded, leaving 15 minutes of picture clock after it closed. A closed alarm shows its
  reason and time and can still be acknowledged. Each alarm has a number for this browser session (in opened
  order, never reused), shown on its row, its map pin and its timeline span. Stays live in review mode, so looking
  at the past never hides a new alarm. *Replay* (card and every row, or a click on the card or row itself) puts the map in review 3 s before the alarm
  opened and keeps that alarm selected while scrubbing; disabled for an alarm older than the saved pictures.
- **Map:** zones (with holes and buffers drawn), sensors (the marker changes when one is booting or silent), live
  objects, neutral grey by shape; an alarmed object is a numbered red pin, dashed once it has left the zone, until
  its alarm is acknowledged. The Next up card names the object's class in a pill and says where it is now. Hovering a row highlights its pin and
  dims the rest; hovering a pin highlights its row; Show on map flies to the object. The alarm hovered or replayed is the map's focus: dashed lines run from the
  sensors detecting its object (`fresh_sensors`, last 3 s) to it, live or at `T`, and the object stays labelled
  "Alarm N" outside its alarm. Vector layers only, no tile
  basemap: the site is offline.
- **Timeline:** slider from `max(oldest_at_ms, live at_ms − 15 min)` to the live `at_ms`, with each alarm drawn
  above it as a numbered span (open red, closed grey, at most three lanes). *Live* mode follows SSE; dragging
  switches to *review* mode (blue: the mode pill, a frame round the map, the review bar) and renders
  `GET /api/snapshot?at=T`; Replay enters it too, with the alarm kept. One click (*Live*, or *Back to live*) returns to live.
- **Themes:** dark, light or the system's, from one set of design tokens. Colour only for meaning: red an alarm to
  act on, amber degraded (connection, sensors; the map is hatched while the connection banner shows), blue the
  past, green live.
- **Times:** stored and sent as UTC epoch ms, shown in the site's zone with the offset (`02:59:15 GMT+2`),
  whatever the browser's zone or language.

**Server state: TanStack Query.** One cache for everything that comes from the backend: REST responses are
queries, the ack is a mutation, and SSE events are written into the same cache (`setQueryData`), so components
read live and fetched data the same way. It also gives us the reconnect re-snapshot (invalidate the query) and
smooth timeline scrubbing (snapshots cached per `T`, previous frame kept while the next loads) without custom code.
UI state (live/review mode, scrubber position, the highlighted alarm or sensor, the map focus) stays in React state.

### Connection flow

Load `/api/site` → open `/api/events` → once connected, load `/api/snapshot` and `/api/alarms`. Every reconnect
repeats the read, so a dropped connection never leaves a stale map. The saved pictures already read in review are read
again too, on a reconnect and when the picture clock goes back (a feed that started over saves the same seconds again). A read that fails retries until it
loads (5xx or network; backoff up to 30 s), because nothing else would read it again while the stream stays up. A backend that loses the *sensor* feed keeps
the SSE stream up; the UI sees it as a picture clock that stops moving, and shows the stale banner. A sensor that stops sending is a separate case: the
sensors pill turns amber, and its popover names the sensor, its state (silent or booting) and since when; it needs
no acknowledgement. If every trusted sensor stops, the picture clock stops and the stale banner covers it.

**Known gap.** An event that arrives while the read is in flight is applied, then overwritten by the older
response. `tracks` corrects itself within a second. A one-off alarm event (closed, acknowledged) stays stale
until that alarm changes again or the page reconnects. The window is one request on the site LAN. Closing it
needs a version on each alarm so the client keeps the newer record. Not built. The ack response has a smaller
gap of its own: it and an `alarm` event can arrive in either order. The client never drops an ack it has (acks
are never removed, so a copy without one is older); anything else stale, such as a response read before the alarm
closed, lasts until the ticker's next event, which follows every ack.

## Repository layout

```
backend/app/        FastAPI app: ingest, pipeline stages, services, api
backend/tests/      stage tests fed from data/replay.txt
frontend/           Next.js app, static export (next build → out/)
Dockerfile          Node stage builds frontend/out; Python stage runs the backend and serves it
docker-compose.yml  replay + backend
Makefile            dev shortcuts: `make help`
```

Code conventions: [`backend-patterns.md`](backend-patterns.md), [`frontend-patterns.md`](frontend-patterns.md).

## Services

How to run, reset and develop: [`README.md`](../README.md). Docker Compose starts two services:

| Service | What | Notes |
|---|---|---|
| `replay` | `replay_server.py` | Listens on `0.0.0.0` so the backend container can reach it. |
| `backend` | FastAPI (uvicorn) | Serves the UI and `/api`. Reads the stream from `replay`; SQLite file on a volume. |

The `backend` image is a multi-stage build: a Node stage runs `next build` and produces `frontend/out`, and the
Python stage copies that folder in and serves it. No Node and no proxy at runtime.
