# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A hiring case study ("Live site picture", task in `BRIEF.md`): a service that consumes a live sensor feed, raises zone-intrusion alarms, and serves an operator UI (live map, alarm queue with acknowledge, 15-minute timeline). The candidate will walk through the code in an interview, so prefer small, explainable code over breadth.

**Current state: built.** `backend/`, `frontend/`, `Dockerfile`, `docker-compose.yml` and `Makefile` exist; infrastructure is in place (config, DB, exceptions, models, broadcaster, `/api/events`, `/api/health`, static mount; frontend providers, fetcher, query client, screen loader). Built: the static site map (`pipeline/zones.py`, `services/site/`, `/api/site`, `components/map/` with zones, buffers and sensors), live tracks (`pipeline/parse.py`, `clean.py`, `tracks.py`, `live.py`; `runtime/ingest.py` + `ticker.py` publishing `tracks`; `services/picture/`, `/api/snapshot`; `lib/api/picture.ts` + `events.ts`, object markers, connection banner), correlation (`pipeline/correlate.py`; the trusted clock and the 1 s pipeline step in `live.py`; one object per physical thing, with a fused position), and alarms (`pipeline/alarms.py`; the pending changes in `live.py`; `services/alarms/`, `GET /api/alarms` and `POST /api/alarms/{id}/ack`; the ticker's persist and publish steps; `interrupted` on a feed reconnect and at process start; `lib/api/alarms.ts`, `lib/time.ts`, `lib/operator.ts`, the alarm queue with acknowledge, alarmed objects as numbered pins on the map), the timeline (the save at the end of the step in `live.py`, the last 900 kept; `/api/snapshot?at=`; `useSnapshot` and `timelineRange` in `lib/api/picture.ts`; `components/timeline/` with alarm spans; review mode on the screen, with the alarm queue kept live), and sensor health (`SensorMonitor` in `pipeline/health.py`, checked in the step in `live.py`; the states in every picture; the state-change log lines in `runtime/ingest.py`; `sensorRows` in `lib/api/picture.ts`, the sensors pill and popover in `components/sensors/`, sensor markers that change with the state), and alarm replay and contributing sensors (`fresh_sensors` on every picture object; `review: { atMs, alarmId }` on the screen, `replayStart` in `lib/api/alarms.ts`, `highlightedAlarmId` in `lib/highlight.ts`; the map follows the replayed alarm only, hover just rings the sidebar card, a click on a pin selects its alarm; the Replay button, "Seen by" chips and the review bar's "Replaying alarm N"; `SensorLines` on the map and the grey focused object), and the operator UI redesign ("Next Up": top bar with mode, connection and sensors pills; the alarm queue; dark/light/auto themes from design tokens). The business rules (correlation, alarm open and close, sensor states, saved pictures, restart) are decided: `DECISIONS.md` has the reasons, the docs have the rules. The design is fixed in these docs, which are the source of truth. Read the relevant one before writing code, and update it (or `DECISIONS.md`) when a decision changes:

| File | Read it for |
|---|---|
| `DECISIONS.md` | The reviewer's file: a summary table, one short entry per open point (decision, why, cost) in data-flow order, a short system summary, **What I did not verify** (a required hand-in section). Keep entries short; the rules go in the docs below |
| `docs/architecture.md` | Pipeline stages, state, API endpoints, SSE events, connection flow and its known gap, planned layout |
| `docs/data-notes.md` | Data issues `#1`–`#13` and the intrusion table with the 8 alarms the end-to-end test expects |
| `docs/backend-patterns.md` | Backend structure, layering rules, ticker/broadcaster/session code patterns |
| `docs/frontend-patterns.md` | Frontend structure, static-export constraints, TanStack Query + SSE patterns |

Provided materials that must not be modified: `replay_server.py`, `data/replay.txt`, `data/site.geojson`, `data/sensors.json`.

## Commands

Available now (root uv project, Python 3.13, dev group = profiling deps only):

```sh
uv sync                                  # install profiling deps (pandas, shapely, pyproj, jupyterlab)
uv run jupyter lab                       # notebooks/01-data-profiling.ipynb backs docs/data-notes.md
python3 replay_server.py                 # NDJSON feed at http://127.0.0.1:8700/stream (stdlib only)
python3 replay_server.py --speed 10      # 10x faster; also --start-at <s>, --port, --host
curl -s 127.0.0.1:8700/status            # replay position
```

The replay clock starts on the **first** client connection and never rewinds; restart the server to replay from the start. A reconnecting client misses what was sent while away. After the recording ends the server accepts connections and closes them with no data.

App (`make help` lists everything; the Makefile unexports the root `VIRTUAL_ENV` so `backend/` uses its own venv):

```sh
make install                  # uv sync (backend) + npm ci (frontend)
make dev                      # replay + API (--reload) + UI on :3000 (rewrites /api → :8000); SPEED=10 for 10x
make test                     # pytest + vitest;  single test: cd backend && uv run pytest tests/test_x.py::test_y
make lint                     # ruff check/format --check + eslint + tsc;  `make format` auto-fixes backend
make build                    # next build: the real check that static export works
make check                    # lint + test + build
make up / make reset          # docker compose up --build (SPEED=10 for 10x) / down -v (wipes the SQLite volume)
```

Tests: backend pytest + pytest-asyncio in `backend/tests/`; frontend Vitest + Testing Library (jsdom).

## Architecture (big picture)

One FastAPI process, one asyncio event loop, serving `/api/*` **and** the Next.js static export (`frontend/out` → `static_dir`, mounted last at `/`). No Node server, no proxy, no CORS at runtime. The site is **offline**: no map tiles, CDN assets or external URLs; the UI uses relative URLs only.

Data flow: `replay_server /stream` → `runtime/ingest.py` → `LiveState.ingest(line)` (runs the pure pipeline: parse → clean/dedup/revision → track store → correlate → zones → alarm state machine → sensor check → one saved picture per second) → pending `AlarmChange`s → `runtime/ticker.py` (1 Hz) persists to SQLite then publishes SSE via `runtime/broadcaster.py` → browser writes SSE events into the TanStack Query cache.

Invariants that span several files and are easy to break:

- **`pipeline/` is pure**: no I/O, DB, asyncio or app imports (stdlib, shapely, pyproj only). It never raises on bad data; it counts, repairs or skips. This is what makes it testable by feeding `data/replay.txt` lines directly.
- **No locks, by construction**: only the ingest task mutates `LiveState`, via synchronous methods. The one exception: the ticker drops committed or rejected alarm changes from the pending list (and counts the rejected ones), also synchronously. Never `await` mid-mutation or block the loop.
- **Time**: domain time is sensor `ts` as integer epoch ms. "Now" is `live.now_ms` (picture clock), never `datetime.now()` / `Date.now()`, so `--speed 10` and tests stay correct. Wall clock is used only for `acked_at` (audit), stored alongside `acked_at_ms`.
- **The ticker is the only publisher of `alarm` SSE events**, and only after commit, reading the row back from the DB (pipeline state knows nothing about acks). The ack route adds the id to `app.state.changed_alarms` via a background task after its commit; it does not publish.
- **Ack is idempotent** via `INSERT … ON CONFLICT DO NOTHING`; first ack wins; closed alarms can still be acked.
- **Layering**: `api` → `services` → `models`/`db`/`pipeline`; `runtime` → `services`/`pipeline`. A service's repository is private to it; `picture` → `alarms`, never back. Services never touch the session directly; repositories never commit.
- **Correlation is required**: each real intrusion is seen by 3–6 sensors with separate per-sensor `track_id`s. One intrusion must open exactly one alarm.
- **No geometry in the browser**: buffers (metric, UTM 32N), polygon holes and point-in-zone live in the backend; `/api/site` sends zones with buffers applied.
- **Frontend**: `app/` holds route files only (`layout.tsx`, `page.tsx`) and declares no components; global CSS is `src/styles/globals.css`. `"use client"` only in `components/providers.tsx` and `components/screen/operator-screen-loader.tsx` (loads the screen with `ssr: false`), plus the shadcn primitives in `components/ui/`, which the CLI generates with it (left as generated); the backend client is `src/lib/api/<resource>.ts` (types, query keys, requests, hooks together; no `types/` folder). Components use those hooks, never `fetch`/`EventSource` directly. TS types mirror Pydantic schemas field for field (snake_case); change both in the same commit. `staleTime: Infinity` so refetches never overwrite newer SSE data. Server error text never reaches the UI; copy lives in `lib/messages.ts`. **Themes**: design tokens are CSS variables in `src/styles/globals.css`, light in `:root` and dark in `.dark` (set by `next-themes`); both themes define the same tokens. Colour only for meaning: `alarm` red, `caution` amber (degraded), `review` blue, `ok` green; everything else neutral. Leaflet layers are styled by CSS classes reading the tokens (unlayered rules under `.site-map`), never by path colours; Leaflet reads a path's `className` only at creation, so a changed look is a new layer (a key). Fonts come from `@fontsource` CSS imports, never `next/font/google`. UI primitives come from shadcn (`components/ui/`, added via the CLI), not hand-written; shadcn uses the **Base UI** variant (`render` prop, not `asChild`). Times shown in site timezone with UTC offset (the recording crosses a DST change).

## Data gotchas (details in `docs/data-notes.md`)

Truncated JSON lines; `rf-2` switches `ts` to float seconds after its reboot and runs ahead (~2 s by arrival, ~3 s by position; it never moves the picture clock); swapped `lat`/`lon` frames (repair, don't drop); duplicate `msg_id`s where the first copy may be broken (keep first **valid** copy); `rev` corrections; out-of-order delivery (order by `ts`); sensors going silent without heartbeats; `track_id` reuse after silence (expire silent tracks). The replay end-to-end test expects the 8 alarms in the "alarm (s)" column of the intrusion table in that file, and none for the two drones that never enter a zone in the fused picture.
