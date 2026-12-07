.DEFAULT_GOAL := help
.PHONY: help install install-backend install-frontend dev dev-replay dev-backend dev-frontend \
        test test-backend test-frontend lint lint-backend lint-frontend format build check \
        up down reset logs clean

# The root venv (profiling notebook) must not leak into backend/'s own uv project.
unexport VIRTUAL_ENV

# Replay speed for `make dev`, `make dev-replay` and `make up`, e.g. `make up SPEED=10`.
SPEED ?= 1

help: ## List the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# --- Setup -----------------------------------------------------------------

install: install-backend install-frontend ## Install backend and frontend dependencies

install-backend:
	cd backend && uv sync

install-frontend:
	cd frontend && npm ci

# --- Develop ---------------------------------------------------------------

dev: ## Replay (:8700) + API (:8000) + UI (http://localhost:3000); Ctrl-C stops all three
	@$(MAKE) -j3 dev-replay dev-backend dev-frontend

dev-replay: ## Replay feed only (SPEED=10 for a 10x run)
	python3 replay_server.py --speed $(SPEED)

# --timeout-graceful-shutdown: an open SSE stream would otherwise hold every reload (see the Dockerfile).
dev-backend: ## API only, with reload
	cd backend && uv run uvicorn app.main:app --reload --port 8000 --timeout-graceful-shutdown 2

dev-frontend: ## UI only (rewrites /api to :8000)
	cd frontend && npm run dev

# --- Quality ---------------------------------------------------------------

test: test-backend test-frontend ## Run all tests

test-backend:
	cd backend && uv run pytest

test-frontend:
	cd frontend && npm test

lint: lint-backend lint-frontend ## Lint and typecheck

lint-backend:
	cd backend && uv run ruff check . && uv run ruff format --check .

lint-frontend:
	cd frontend && npm run lint && npm run typecheck

format: ## Auto-fix backend lint and formatting
	cd backend && uv run ruff check --fix . && uv run ruff format .

build: ## Static export of the UI (next build): the real check that the export works
	cd frontend && npm run build

check: lint test build ## Everything: lint, tests, export build

# --- Docker ----------------------------------------------------------------

up: ## Build and start replay + app on http://localhost:8000 (SPEED=10 for a 10x run)
	REPLAY_SPEED=$(SPEED) docker compose up --build

down: ## Stop the containers (keeps alarms and acks)
	docker compose down

reset: ## Stop and wipe the SQLite volume: the next `make up` starts from scratch
	docker compose down -v

logs: ## Follow container logs
	docker compose logs -f

clean: ## Remove local build output and the dev database
	rm -rf backend/var frontend/.next frontend/out
