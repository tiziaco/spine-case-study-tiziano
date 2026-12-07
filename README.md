# Live site picture

A service that turns a live sensor feed into alarms, and an operator screen with a live map, the alarm list and a 15-minute timeline. The task is in [`BRIEF.md`](BRIEF.md).

> **Status:** built. The app starts, builds in Docker and shows the site map (zones, buffers, sensors) and the live feed, with one marker per object. Alarms are raised, listed and acknowledged. The timeline shows the picture at any second of the last 15 minutes, with the alarm list kept live. A sensor that is booting or silent is named in the panel next to the map with the time since when, and its marker changes.

## Run

```sh
docker compose up
```

Then open <http://localhost:8000>.

This starts two containers: the replay server, which plays the recorded 20-minute feed as if it were live, and the app, which serves both the API and the UI. The replay clock starts when the app first connects.

### Start again from the beginning

```sh
docker compose down -v
docker compose up
```

Alarms and acknowledgements are stored in SQLite on a Docker volume, and the recording always replays the same 20 minutes. Without `-v`, which removes the volume, a second run shows the first run's alarms next to the new ones, at the same times.

A database file made by an older version of the app is refused at start, with a message: there are no migrations. Delete it and start again: `make clean` in development, `make reset` for Docker.

## Develop

Needs `uv`, Node 24 and `make`. Run `make help` for every target.

```sh
make install      # backend (uv) and frontend (npm) dependencies
make dev          # replay (:8700) + API (:8000) + UI on http://localhost:3000; Ctrl-C stops all three
make check        # lint, typecheck, tests, static-export build
```

`make dev` runs these three, which also work on their own in separate terminals:

```sh
python3 replay_server.py                                                            # the feed, on :8700
cd backend && uv run uvicorn app.main:app --port 8000 --timeout-graceful-shutdown 2  # the API
cd frontend && npm run dev                                                          # the UI, on http://localhost:3000
```

In development the Next.js dev server rewrites `/api` to the backend, so the browser uses the same relative URLs as in the Docker build.

`python3 replay_server.py --speed 10` (or `make dev SPEED=10`) plays the feed ten times faster. With Docker: `make up SPEED=10` (or `REPLAY_SPEED=10 docker compose up`).

## Documents

| File | What it covers |
|---|---|
| [`DECISIONS.md`](DECISIONS.md) | The decisions made and why, and what was not verified. |
| [`docs/architecture.md`](docs/architecture.md) | Components, pipeline stages, state, API. |
| [`docs/data-notes.md`](docs/data-notes.md) | What the provided data contains, with the issues found. |
| [`docs/backend-patterns.md`](docs/backend-patterns.md) | How the backend code is written. |
| [`docs/frontend-patterns.md`](docs/frontend-patterns.md) | How the frontend code is written. |
| [`notebooks/01-data-profiling.ipynb`](notebooks/01-data-profiling.ipynb) | The analysis behind the data notes. |
