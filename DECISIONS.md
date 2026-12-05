# Decisions

Short record of what I chose and why. Architecture details: [`docs/architecture.md`](docs/architecture.md).
Data findings that drive many of these: [`docs/data-notes.md`](docs/data-notes.md).

## 1. Stack: FastAPI backend + Next.js static export, one process on site

- **Backend in Python.** The zone logic (polygon holes, 75 m buffer in a metric projection) is already validated with shapely/pyproj in the profiling notebook. Re-implementing it in JS means re-validating it.
- **Frontend in Next.js.** It is the framework I use in production, so it is the one I can change and explain fastest.
- **Exported as static files (`output: 'export'`).** It is one operator screen: nothing needs server rendering, route handlers or middleware. The build writes plain files, so no Node server runs on site. Node is used only in the Docker build stage.
- **FastAPI serves the exported files and the API.** The browser sees one origin (no CORS), nothing sits between it and the SSE stream, and an offline site gets one image and one process to load and restart. UI and API ship together, so they cannot be out of step.
- **No reverse proxy here.** A real site needs TLS, terminated by a proxy with a site-internal CA (no public CA is reachable offline). Not built in this case study.

## 2. Storage: SQLite for alarms and acks, in-memory for the 15-minute picture

- **Alarms and acknowledgements → SQLite.** They are the operator's record ("who, when"); losing an ack on restart is a real failure.
- **Track history → in-memory ring buffer (15 min).** ~45k rows, bounded, expires by design. After a restart the feed for the downtime is gone anyway (the replay server doesn't backfill), so persisting it buys little.
- **Cost of that choice: a restart empties the timeline.** The 15 minutes before the restart are lost too, and the timeline refills as new data arrives. Accepted for this case study. On a real site that is the window an operator wants after a crash, so I would persist it there.

## 3. Transport: SSE for server → client, REST for acknowledgements

- Almost all traffic is server → client. SSE and WebSocket have the same push latency; SSE adds built-in reconnect, plain HTTP and `curl`-ability.
- Acks are rare, need a clear success/failure and must be idempotent → `POST /api/alarms/{id}/ack`. The result is broadcast over SSE so every open screen updates.
- On (re)connect the client subscribes first, then loads a REST snapshot, so a dropped connection never leaves a stale map.
- **Known gap in that flow.** An event that arrives while the snapshot request is in flight is applied, then overwritten by the older response. `tracks` corrects itself within a second. A one-off alarm event (closed, acknowledged) would stay stale until that alarm changes again or the page reconnects. The window is one request on the site LAN. Closing it needs a version on each alarm so the client keeps the newer record; not built.
- All `alarm` events have one publisher, the 1 Hz ticker, which reads each changed alarm back from the database. An ack therefore reaches the other screens within a second, and two writers can never publish the same alarm out of order.
- Track updates are pushed as a **1 Hz batch**, not per raw detection (~50/s with duplicates and corrections).

## 4. Offline site: nothing is fetched from the internet at runtime

- **No map tiles.** A tile server is an internet dependency. The map draws vector layers only (zones, sensors, objects) on a plain background. A real site would serve tiles from the local server.
- **No CDN assets.** Fonts, scripts and icons are bundled in the build.
- **No configuration per host.** The UI uses relative URLs, so the same image runs on any site server.

## What I did not verify

- **Server clock on an offline site.** `acked_at` is the server's wall clock and is the audit record. Without internet NTP the server has to sync to a site time source (the towers already have a PTP grandmaster). Not checked.
- **Operator identity.** The operator name is typed into the UI and trusted by the backend. A real site needs authentication that works offline (local accounts or an on-site identity provider), with the operator taken from the session.
- **Installing without internet.** `docker compose up` builds the images, which pulls base images and packages. On site the images would be built elsewhere and loaded. That path is untested.
- **TLS.** Everything is served over plain HTTP (decision 1).
- **SSE through the Next.js development rewrite.** Development only; production has no proxy in front of the stream.
