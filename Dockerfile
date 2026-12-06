# syntax=docker/dockerfile:1

# Stage 1: build the UI as plain static files (frontend/out). Node is used here only.
FROM node:24-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: the app. One process serves /api and the exported UI. No Node, no proxy.
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy

COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev

COPY backend/app ./app
COPY data/site.geojson data/sensors.json ./data/
COPY --from=ui /ui/out ./static

# Non-root; var/ holds the SQLite file and is mounted as a volume (it inherits this ownership).
RUN useradd --system --no-create-home app && mkdir var && chown app var
USER app

ENV PATH="/app/.venv/bin:$PATH" \
    APP_DATA_DIR=/app/data \
    APP_STATIC_DIR=/app/static \
    APP_DATABASE_URL=sqlite+aiosqlite:////app/var/app.db
EXPOSE 8000
# SSE streams never end by themselves, and uvicorn waits for open connections before it shuts down:
# without a timeout, every connected browser would hold `docker compose stop` until the SIGKILL.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "2"]
