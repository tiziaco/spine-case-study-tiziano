# Architecture

Why these choices: [`DECISIONS.md`](../DECISIONS.md). What the data looks like: [`data-notes.md`](data-notes.md)
(issue numbers `#n` below refer to it).

**The picture**: everything known to be on site at a given moment (objects, alarms, sensor health). **The
picture clock** (`live.now_ms`) is the sensor time it stands at, never the wall clock.

## Overview

```
┌──────────────────┐  NDJSON   ┌──────────────────────── backend (FastAPI, one process) ───────────────────────┐
│ replay_server.py │──/stream─▶│ ingest ─▶ clean ─▶ track store ─▶ correlate ─▶ zones ─▶ alarm engine        │
└──────────────────┘           │                        │                                   │                 │
                               │                 history buffer                          SQLite             │
                               │                  (15 min, RAM)                    (alarms, acks)           │
                               │                        └──────────────┬───────────────────┘                 │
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
| 1 | **Ingest** | Stream `GET /stream`, split lines, reconnect with backoff. Missed data while disconnected is gone; a new connection starts a fresh picture (tracks, keys, clock) from its first line, so one that sends nothing keeps the last picture. | — |
| 2 | **Parse** | JSON decode; skip and count bad lines. Route `status` vs `detection`. | #1 |
| 3 | **Validate / normalise** | Drop rows without a valid position; swap `lat`/`lon` back when that puts the point on site (within 10 km of the sensors' mean position); convert `ts` to integer ms. | #2, #3, #4 |
| 4 | **Dedup** | Keep the first *valid* copy per `msg_id` (validation runs first). Bounded by a TTL. | #5 |
| 5 | **Revision** | Highest `rev` per `(sensor, track_id, ts)` wins. | #6 |
| 6 | **Track store** | Latest state per `(sensor, track_id)`, ordered by `ts`; a late message never moves a track backwards. Silent tracks expire, so a reused ID starts fresh. | #9, #13 |
| 7 | **Correlate** | Group sensor tracks that see the same physical object into one **object**. | one object = 3–6 tracks |
| 8 | **Zones** | Point-in-zone for each object in a local metric CRS (UTM 32N), holes respected, buffers applied. | hole, buffer |
| 9 | **Alarm engine** | Open an alarm when an alarm-class object is in a zone; debounce entry/exit; close when it leaves or expires. | flicker, one-frame hits |
| — | **Sensor health** | Liveness from heartbeats and detections; `booting`/silent → degraded. | #10, #11, #12 |

Open design points (correlation method, debounce thresholds, which clock to trust for `rf-2`) are decided and
recorded in `DECISIONS.md` as they are implemented.

## State

| Data | Where | Lifetime |
|---|---|---|
| Current tracks, objects, sensor health | memory | live |
| Object history (positions over time) | memory, ring buffer indexed by `ts` | last 15 min |
| Dedup / revision keys | memory | TTL: 5 min of picture time |
| Alarms, acknowledgements | SQLite (WAL) | permanent |

SQLite schema (initial):

```sql
alarm(id, zone_id, object_id, object_class, opened_at_ms, last_seen_at_ms, closed_at_ms, lat, lon)
ack(alarm_id PK → alarm.id, operator, acked_at, acked_at_ms)   -- one ack per alarm
```

`*_ms` columns are sensor time (epoch ms); `acked_at` is wall-clock UTC, the moment the operator acted.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/site` | Zones (GeoJSON geometry, plus the buffered geometry or `null`), sensors, site timezone. Static: loaded once at startup. |
| GET | `/api/snapshot?at=<ts>` | Objects (each with the alarms it is part of) and sensor health at `ts` (default: now). Used on connect and by the timeline. Built so far: the live picture, `{at_ms, objects}`, no `at`. |
| GET | `/api/alarms` | Alarm list, each with its ack if any. |
| POST | `/api/alarms/{id}/ack` | Body `{operator}`. Idempotent: the first ack wins; re-acking returns it. Returns the alarm. |
| GET | `/api/events` | SSE stream (below). |
| GET | `/api/health` | Sensor feed connection state, picture clock, data-quality counters (one per cleaning rule). |

SSE events:

| Event | When | Payload |
|---|---|---|
| `tracks` | every 1 s | picture clock `at_ms`, objects with position, class, contributing sensors, last seen |
| `alarm` | opened / updated / closed / acknowledged | full alarm record |
| `sensor` | health changes | sensor id, state, last seen |

- `tracks` is a 1 Hz batch, not one event per raw detection (~50/s, with duplicates and corrections).
- All `alarm` events have one publisher, the 1 Hz ticker, which reads each changed alarm back from the database
  after commit. An ack therefore reaches the other screens within a second, and two writers can never publish
  the same alarm out of order.

## Frontend

Next.js (App Router, static export) with React + TypeScript, Leaflet for the map, TanStack Query for server state.
The build produces plain files; the screen itself runs only in the browser.

- **Map:** zones (with holes and buffers drawn), sensors, live objects; alarmed objects highlighted. Vector
  layers only, no tile basemap: the site is offline.
- **Alarm list:** unacknowledged first, then oldest first; what, zone, since when, where; ack button.
  Stays live in review mode, so looking at the past never hides a new alarm.
- **Timeline:** slider over the last 15 min. *Live* mode follows SSE; dragging switches to *review* mode and
  renders `GET /api/snapshot?at=T`. One click returns to live.

**Server state: TanStack Query.** One cache for everything that comes from the backend: REST responses are
queries, the ack is a mutation, and SSE events are written into the same cache (`setQueryData`), so components
read live and fetched data the same way. It also gives us the reconnect re-snapshot (invalidate the query) and
smooth timeline scrubbing (snapshots cached per `T`, previous frame kept while the next loads) without custom code.
UI state (live/review mode, scrubber position, selection) stays in React state.

### Connection flow

Load `/api/site` → open `/api/events` → once connected, load `/api/snapshot` and `/api/alarms`. Every reconnect
repeats the read, so a dropped connection never leaves a stale map. A backend that loses the *sensor* feed keeps
the SSE stream up; the UI sees it as a picture clock that stops moving, and shows the stale banner.

**Known gap.** An event that arrives while the read is in flight is applied, then overwritten by the older
response. `tracks` corrects itself within a second. A one-off alarm event (closed, acknowledged) stays stale
until that alarm changes again or the page reconnects. The window is one request on the site LAN. Closing it
needs a version on each alarm so the client keeps the newer record. Not built.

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
