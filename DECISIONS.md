# Decisions

Short record of what I chose and why. Architecture details: [`docs/architecture.md`](docs/architecture.md).
Data findings that drive many of these: [`docs/data-notes.md`](docs/data-notes.md).

## 1. Stack: FastAPI backend + React SPA (Vite)

- **Backend in Python.** The zone logic (polygon holes, 75 m buffer in a metric projection) is already validated with shapely/pyproj in the profiling notebook. Re-implementing it in JS means re-validating it.
- **Frontend React SPA.** It is one operator screen: SSR, routing and server components add a second server without benefit.
- **nginx serves the SPA and proxies `/api`.** Frontend and backend deploy separately, and the browser still sees one origin (no CORS). Next.js would also avoid nginx, but only by running a Node server used for nothing else. SSE passes through nginx unbuffered via `X-Accel-Buffering: no` from the backend.

## 2. Storage: SQLite for alarms and acks, in-memory for the 15-minute picture

- **Alarms and acknowledgements → SQLite.** They are the operator's record ("who, when"); losing an ack on restart is a real failure.
- **Track history → in-memory ring buffer (15 min).** ~45k rows, bounded, expires by design. After a restart the feed for the downtime is gone anyway (the replay server doesn't backfill), so persisting it buys little.

## 3. Transport: SSE for server → client, REST for acknowledgements

- Almost all traffic is server → client. SSE and WebSocket have the same push latency; SSE adds built-in reconnect, plain HTTP and `curl`-ability.
- Acks are rare, need a clear success/failure and must be idempotent → `POST /api/alarms/{id}/ack`. The result is broadcast over SSE so every open screen updates.
- On (re)connect the client subscribes first, then loads a REST snapshot, so nothing published in between is lost and a dropped connection never leaves a stale map.
- Track updates are pushed as a **1 Hz batch**, not per raw detection (~50/s with duplicates and corrections).
