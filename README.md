# Live site picture

A service that turns a live sensor feed into alarms, and an operator screen with a live map, the alarm list and a 15-minute timeline. The task is in [`BRIEF.md`](BRIEF.md).

<p align="center">
  <img src="docs/screenshots/19-two-open-alarms.png" alt="The operator screen with two open alarms" width="720">
</p>

## Run

Needs Docker with Compose v2. Nothing else: no Python, `uv`, Node or `make` on your machine. Ports 8000 and 8700 must be free.

```sh
docker compose up --build
```

Then open <http://localhost:8000>.

This starts two containers: the replay server, which plays the recorded 20-minute feed as if it were live, and the app, which serves both the API and the UI. The replay clock starts when the app first connects. The first run builds the image and needs internet for the base images and packages.

If you have `make`, each command has a shortcut:

| Make | Docker | What it does |
|---|---|---|
| `make up` | `docker compose up --build` | Build and start on <http://localhost:8000> |
| `make up SPEED=10` | `REPLAY_SPEED=10 docker compose up --build` | The same, with the feed ten times faster |
| `make down` | `docker compose down` | Stop the containers, keep alarms and acknowledgements |
| `make reset` | `docker compose down -v` | Stop and wipe the database |
| `make logs` | `docker compose logs -f` | Follow the container logs |

### Start again from the beginning

```sh
docker compose down -v
docker compose up --build
```

Alarms and acknowledgements are stored in SQLite on a Docker volume, and the recording always replays the same 20 minutes. Without `-v`, which removes the volume, a second run shows the first run's alarms next to the new ones, at the same times.

A database file made by an older version of the app is refused at start, with a message: there are no migrations. Delete it and start again: `make reset` for Docker, `make clean` in development.

## Develop

Only for working on the code. Needs `uv`, Node 24 and `make`. None of them is needed to run the app in Docker.

```sh
make install      # backend (uv) and frontend (npm) dependencies
make dev          # replay (:8700) + API (:8000) + UI on http://localhost:3000; Ctrl-C stops all three
make check        # lint, typecheck, tests, static-export build
```

| Target | What it does |
|---|---|
| `make help` | List every target |
| `make install` | Install backend (`uv sync`) and frontend (`npm ci`) dependencies |
| `make dev` | Replay, API and UI together. `make dev SPEED=10` plays the feed ten times faster |
| `make dev-replay` | The feed only, on :8700 |
| `make dev-backend` | The API only, on :8000, with reload |
| `make dev-frontend` | The UI only, on <http://localhost:3000> |
| `make test` | Backend (`pytest`) and frontend tests |
| `make lint` | Lint and typecheck, backend and frontend |
| `make format` | Fix backend lint and formatting |
| `make build` | Static export of the UI |
| `make check` | `lint`, `test` and `build` |
| `make clean` | Remove local build output and the dev database |

`make dev` runs these three, which also work on their own in separate terminals:

```sh
python3 replay_server.py                                                            # the feed, on :8700
cd backend && uv run uvicorn app.main:app --port 8000 --timeout-graceful-shutdown 2  # the API
cd frontend && npm run dev                                                          # the UI, on http://localhost:3000
```

In development the Next.js dev server rewrites `/api` to the backend, so the browser uses the same relative URLs as in the Docker build.

The data-profiling notebook has its own environment at the repo root: `uv sync`, then `uv run jupyter lab`.

## Documents

| File | What it covers |
|---|---|
| [`DECISIONS.md`](DECISIONS.md) | The decisions made and why, and what was not verified. |
| [`docs/architecture.md`](docs/architecture.md) | Components, pipeline stages, state, API. |
| [`docs/data-notes.md`](docs/data-notes.md) | What the provided data contains, with the issues found. |
| [`docs/backend-patterns.md`](docs/backend-patterns.md) | How the backend code is written. |
| [`docs/frontend-patterns.md`](docs/frontend-patterns.md) | How the frontend code is written. |
| [`notebooks/01-data-profiling.ipynb`](notebooks/01-data-profiling.ipynb) | The analysis behind the data notes. |
