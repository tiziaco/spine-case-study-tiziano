# Backend patterns

FastAPI, async SQLAlchemy, SQLite. Adapted from the Genie Platform server to this case study: most of the work
is a long-running pipeline fed by a live stream, not request/response CRUD. What the app does is in
[`architecture.md`](architecture.md); this file is how the code is written.

## Structure

```
backend/
  app/
    main.py                  # app, lifespan (engine, live state, background tasks), handlers, static UI mount
    config.py                # Settings, read from env
    logs.py                  # log format: the default one plus the `extra` fields
    db/
      engine.py              # engine, session factory, SQLite pragmas
      session.py             # DbSession (requests) + transaction() (background tasks)
    exceptions/
      base.py                # ServiceError + category classes
      handlers.py            # the three handlers
    models/                  # SQLAlchemy tables: Alarm, Ack
    schemas/                 # Pydantic: API responses, SSE payloads, ErrorResponse
    pipeline/                # pure domain logic: no I/O, no DB, no asyncio
      parse.py               # line → message, bad lines counted
      clean.py               # validate, repair, dedup, revisions
      tracks.py              # track store: latest state per (sensor, track_id), expiry after the timeout
      correlate.py           # sensor tracks → objects (same class, distance gate), fused position
      zones.py               # build_zones (buffers in UTM 32N) + point-in-zone, from parsed GeoJSON
      alarms.py              # alarm state machine (3 s inside to open, 5 s outside to close) → AlarmChange
      health.py              # SensorMonitor: ok / booting / silent after 5 s, checked in the step
      live.py                # LiveState: wires the stages, owns all in-memory state, saves one picture per picture-clock second
    services/
      alarms/                # service.py, repository.py, exceptions.py, __init__.py
      picture/               # the live picture and the saved picture at T, from LiveState; no repository, no database
      site/                  # startup: reads site.geojson + sensors.json, builds SiteOut; no repository
    runtime/
      ingest.py              # stream reader, reconnect loop
      ticker.py              # 1 Hz, wall clock: persist alarm changes, publish SSE
      broadcaster.py         # SSE fan-out
    api/
      deps.py                # DbSession, Live, Site, Broadcaster, ChangedAlarms dependencies
      router.py              # mounts route files under /api
      routes/                # site.py, snapshot.py, alarms.py, events.py, health.py
  tests/
```

### Rules

- Imports go downward only: `api` → `services` → `models` / `db` / `pipeline`. `runtime` → `services` / `pipeline`.
  Everything may import `exceptions` and `config`.
- **`pipeline/` imports nothing from the app** except its own modules (stdlib, shapely, pyproj only). It is
  plain classes and functions: state in, state and results out. That is what makes it testable from `replay.txt`.
- **`pipeline/` never reads files.** Services read static config at startup and pass it in (below).
- A service's repository is private to it. `picture` calls `alarm_service`, never `alarm_repository`.
- Routes import from the service package root: `from app.services.alarms import alarm_service, AlarmNotFoundError`.
- Services call each other in one direction only: `picture` → `alarms`, never back.
- `models/` stays shared: one place that imports every table for `create_all`.

### Where logic goes

Anything computed from the sensor stream or the static site, in memory and synchronously, goes in `pipeline/`,
including its setup: zone buffers are built in `pipeline/zones.py`, next to the point-in-zone check, so both use
the same CRS and the same shapes. Anything that reads or writes the DB, or answers a request with more than a
stored value, goes in a service; its queries go in that service's `repository.py`. Files are read by services at
startup and passed into the pipeline already parsed. `runtime/` connects the two.

The pipeline's own types stay with the code that builds and uses them, and the layers above import them:
`site_service` takes `Zone` from `pipeline/zones.py`, and the ticker hands `AlarmChange` from `pipeline/alarms.py`
to `alarm_service`. `schemas/` holds API shapes and `models/` holds tables; neither is a home for domain types.

## Configuration (`config.py`)

One `Settings` class for the whole app. It sits at the top of `app/`, not in `db/`, because the ingest and the
pipeline need it as much as the engine does.

```python
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="APP_")

    stream_url: str = "http://127.0.0.1:8700/stream"
    database_url: str = "sqlite+aiosqlite:///./var/app.db"
    data_dir: Path = Path("data")            # site.geojson, sensors.json
    static_dir: Path = Path("static")        # the exported UI; absent in dev and tests
    history_window_s: int = 900              # the timeline's 15 minutes
    tick_interval_s: float = 1.0             # SSE publish + alarm persist cadence
    track_timeout_s: float = 10.0            # a track silent this long is dropped (#13); 1.6 s above the worst first-copy lag (8.4 s)
    correlation_gate_airborne_m: float = 150.0   # drone, bird
    correlation_gate_ground_m: float = 50.0      # person, vehicle, unknown
    fusion_fresh_s: float = 3.0              # tracks updated this recently make the object's position
    untrusted_clock_sensors: frozenset[str] = frozenset({"rf-2"})   # never move the picture clock; env: '["rf-2"]'
    clock_quorum: int = 2                    # trusted sensors that must agree within 60 s to start the clock
    sensor_silent_s: float = 5.0             # no message of any kind this long (picture clock): silent
    alarm_open_checks: int = 3               # consecutive 1 s checks inside, to open
    alarm_close_checks: int = 5              # consecutive 1 s checks outside, to close as `left`
    ingest_enabled: bool = True              # off in API tests


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

## Time

- **Domain time is sensor time**: `ts` as integer epoch milliseconds (`EpochMs = int`), everywhere in
  `pipeline/`, in alarm columns and in API payloads.
- **"Now" is the picture clock**: `live.now_ms`, the latest timestamp from a sensor with a trusted clock. `rf-2`
  never moves it. Never `datetime.now()` in domain code. Under `--speed 10`, wall time would make the 15-minute
  window and every "since" wrong, and tests would stop being deterministic.
- **Wall-clock time only for real-world facts**: the moment an operator acknowledged. An ack stores both:
  `acked_at` (UTC wall clock, the audit record) and `acked_at_ms` (picture clock: places the ack on
  the timeline, and is the ack time the alarm list shows).
- **Rules that count seconds count picture-clock seconds, inside the pipeline**: zone checks, alarm open and
  close, sensor silence, picture saves. The ticker's wall-clock second is a publish cadence only. At `--speed 10`
  a wall-clock save would keep one picture per 10 s of site time.
- SQLite returns `DateTime(timezone=True)` without tzinfo: store UTC, attach `timezone.utc` on read.

## Live state and concurrency

One process, one event loop. Three things run on it: the ingest task, the ticker task and HTTP handlers.

- `LiveState` (created in the lifespan, stored on `app.state.live`) owns all in-memory state: tracks, objects,
  history, dedup keys, sensor health, pending alarm changes, counters.
  It takes plain values (site centre, track timeout, the two correlation gates, the fusion freshness, the
  untrusted clock sensors, the id token, the zones, the two alarm counts, the number of pictures kept, the sensor
  ids and the silence limit), not `Settings`: `pipeline/` imports nothing from the app.
- The pending alarm changes are a dict: the latest change per alarm id. A change is the alarm's whole state, so a
  newer one replaces an older one. Writes stay at one per changed alarm per tick at any replay speed, and a
  database outage cannot grow the queue.
- **Only the ingest task changes the picture**, through synchronous methods (`live.ingest(line)`). Handlers only
  read. The ticker reads too, with one exception: it removes alarm changes from the pending list once they are
  committed, or rejected for good, which it also counts (a synchronous call). Since a sync method never yields to the loop, nobody sees a half-applied
  message: no locks.
- Never `await` in the middle of a mutation, and never do blocking work on the loop (prepared shapely
  geometries keep zone checks in microseconds).

## Background tasks (`runtime/`)

Started in the lifespan, cancelled on shutdown. A task that dies must be loud, not silent.

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    engine = create_engine(settings.database_url)
    await check_connection(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)   # no migrations: an older file is refused, not migrated
    try:
        await check_schema(engine, Base.metadata)
    except SchemaMismatchError:
        await engine.dispose()
        raise

    app.state.session_factory = create_session_factory(engine)
    async with transaction(app.state.session_factory) as session:   # a fresh picture: see Ingest, below
        if interrupted := await alarm_service.interrupt_open(session):
            logger.info("alarms_interrupted", extra={"count": interrupted})
    zones = site_service.load_zones(settings.data_dir)          # read once, shared by map and alarm check
    app.state.site = site_service.site_out(settings.data_dir, zones)
    app.state.live = LiveState(
        site_centre=site_service.centre(app.state.site),
        track_timeout_ms=round(settings.track_timeout_s * 1000),
        gate_airborne_m=settings.correlation_gate_airborne_m,
        gate_ground_m=settings.correlation_gate_ground_m,
        fusion_fresh_ms=round(settings.fusion_fresh_s * 1000),
        untrusted_clock_sensors=settings.untrusted_clock_sensors,
        clock_quorum=settings.clock_quorum,
        id_token=secrets.token_hex(4),   # makes object and alarm ids unique across restarts: `<token>-<n>`
        zones=zones,
        alarm_open_checks=settings.alarm_open_checks,
        alarm_close_checks=settings.alarm_close_checks,
        pictures_kept=settings.history_window_s,   # one picture per second: the window in seconds
        sensors=[sensor.id for sensor in app.state.site.sensors],
        sensor_silent_ms=round(settings.sensor_silent_s * 1000),
    )
    app.state.broadcaster = Broadcaster()
    app.state.changed_alarms = set()   # ids of alarms committed but not yet published (see Ticker)

    tasks: list[asyncio.Task] = []
    if settings.ingest_enabled:
        tasks = [
            asyncio.create_task(run_ingest(settings, app.state.live), name="ingest"),
            asyncio.create_task(run_ticker(settings, app.state), name="ticker"),
        ]
        for task in tasks:
            task.add_done_callback(log_task_exit)   # logs an exception if a task ever ends
    yield
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    await engine.dispose()
```

### Ingest: reconnect forever, never crash

```python
async def run_ingest(settings: Settings, live: LiveState) -> None:
    backoff = 1.0
    timeout = httpx.Timeout(10.0)   # also a read timeout: 10 s without a line = stalled feed
    async with httpx.AsyncClient(timeout=timeout) as client:
        while True:
            try:
                async with client.stream("GET", settings.stream_url) as response:
                    response.raise_for_status()
                    live.stream_connected()
                    async for line in response.aiter_lines():
                        backoff = 1.0        # reset on data, not on connect
                        try:
                            live.ingest(line)
                            log_sensor_changes(live)   # the sensor state changes this line's step found
                        except Exception:
                            logger.exception("ingest_failed")   # a bug, not bad data: skip the line, keep reading
                logger.warning("stream_ended")
            except httpx.HTTPError as e:
                logger.warning("stream_disconnected", extra={"error": type(e).__name__})
            except Exception:
                logger.exception("stream_failed")   # a bug outside the pipeline: reconnect
            live.stream_disconnected()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30.0)
```

Missed data while disconnected is gone (the feed is live). `live.stream_*` feeds `/api/health`.

- **A new connection starts a fresh picture, from its first line.** `stream_connected()` marks a reset; the first
  line the connection delivers clears the tracks, the objects, the picture, the dedup and revision keys and the
  picture clock (counters, the object id counter and the saved pictures stay; a feed that started over drops the
  saves, below). Every sensor is `ok` again once the
  clock restarts. The tracks are stale after a gap anyway, and the source may have restarted on another clock: a restarted
  replay server starts its recording over, and without the reset every message would look late or duplicate and
  the picture would freeze. Resetting on the first line, not on connect, keeps the last picture when a connection
  delivers nothing (the replay server after the recording ends).
- **The clock starts when trusted sensors agree.** After a reset (and at process start) no line sets the clock alone:
  `_start_clock` keeps each trusted sensor's latest time and starts the clock once `clock_quorum` (2) of them lie
  within `MAX_AHEAD_MS` (60 s), at the latest of them. Until then there is no picture (`at_ms` null) and detections
  are skipped and counted (`no_clock`), before dedup. A sensor whose clock is far off agrees with no one, and once the
  clock runs its lines are dropped as `future_ts` or never move it. Tests that are about other rules start the clock
  with one line (`clock_quorum=1` in `tests/lines.py` and `conftest.py`); the quorum has its own tests, and the replay
  test runs with 2.
- **Each step ends with the save**, once per second of picture clock: `LiveState` keeps the last `pictures_kept`
  in a `deque` and never rewrites one. A step for a second already saved adds none: the first line after a
  reconnect can land in the second saved just before the drop (ingest retries after 1 s and lines lag 0.3–1.2 s),
  and the first save for a second is final, so `?at=` never changes its answer. `saved_at(T)` returns the save at
  or before `T`; `oldest_at_ms` is the oldest one's time.
- **A feed that starts over drops the saves.** When the clock starts more than the track timeout (10 s) behind the
  newest save, the feed is another run: a restarted replay server plays its recording from the start. Its saves
  would be ahead of the clock, so no step would save until the clock passed them, and `?at=` would answer with the
  earlier run's objects. `_start_clock` clears them. A clock a few seconds behind is an ordinary reconnect whose
  first lines are late: those saves stay.
- **A fresh picture closes the open alarms.** They close as `interrupted` at their last seen time (or their opened time
  if that is later), at process start and on a feed reconnect alike. Nothing is re-attached: if the intruder is still
  there, a new alarm opens 2–3 s after data returns, on a new object id. Object ids never repeat, across restarts too,
  so an old alarm can never point at a new object. At process start the pipeline is empty and the open rows are only in
  SQLite, so the lifespan closes them through `alarm_service.interrupt_open` before ingest starts, and publishes nothing
  (no browser is connected yet). On a feed reconnect the first line's reset runs the alarm rules' `interrupt()` first,
  and the closes go to the pending store like any other change. Ids are a random run token made at start plus a counter:
  `a3f9c2e1-17` for objects, `a3f9c2e1-a3` for alarms.
- **`Exception` is caught too, per line.** The pipeline never raises on bad data, so anything else is a bug. The
  line is logged and skipped and reading goes on: a reconnect would reset the picture and lose what is sent
  meanwhile. The outer handler catches bugs outside the pipeline and reconnects; a dead ingest task would leave
  the operator a frozen picture.

The backoff resets when a line arrives. A feed that accepts the connection and closes it without sending data
keeps backing off up to 30 s. The replay server does exactly that once the recording has ended; resetting on
connect would retry it every second forever.

### Ticker: persist, then publish

Every `tick_interval_s` the ticker does three things in order: persist the pending alarm changes, publish the
alarms that changed, publish the picture stored by the pipeline's last step as a `tracks` event. Persisting per
tick (not per message) keeps writes at ~1/s.

```python
async def tick(state: State) -> None:
    # 1. Persist. Each change in its own transaction, oldest first.
    for change in state.live.pending_alarm_changes():        # a copy: nothing is removed yet
        try:
            async with transaction(state.session_factory) as session:
                await alarm_service.apply_change(session, change)
        except OperationalError:
            break                                            # transient (locked, disk): retry next tick
        except Exception:
            logger.exception("alarm_change_rejected", extra={"alarm_id": change.alarm_id})
            state.live.drop_alarm_change(change, rejected=True)   # would fail forever: drop it, loudly
            continue
        state.live.drop_alarm_change(change)                 # committed
        state.changed_alarms.add(change.alarm_id)

    # 2. Publish every alarm whose row changed, read back from the DB. Emptied in place: the ack route holds this set.
    ids = set(state.changed_alarms)
    state.changed_alarms.clear()
    if ids:
        try:
            async with transaction(state.session_factory) as session:
                alarms = await alarm_service.get_many(session, ids)
        except Exception:
            logger.exception("alarm_publish_failed", extra={"alarm_ids": sorted(ids)})
            state.changed_alarms |= ids                      # not published: try again next tick
            alarms = []                                      # ...but still publish the picture
        for alarm in alarms:
            state.broadcaster.publish("alarm", AlarmOut.model_validate(alarm))

    # 3. Publish the picture the pipeline's last step stored; the ticker builds nothing. The pipeline returns its
    #    own types; the picture service makes the API shape, the same one GET /api/snapshot returns.
    state.broadcaster.publish("tracks", picture_service.live(state.live))
```

- **Publish after commit**, so a client never sees an alarm the DB doesn't have.
- **`pending_alarm_changes()` is the latest change per alarm.** An alarm that opened and closed between two ticks
  is written once, already closed. `drop_alarm_change(change)` removes the entry only if it is still that same
  change: one replaced while the ticker awaited its commit stays pending for the next tick.
- **SSE alarm payloads are read back from the DB**, never built from pipeline state: the pipeline knows nothing
  about acks, and a pipeline-built record would overwrite an ack on every client.
- **The ticker is the only publisher of `alarm` events.** Anything else that changes an alarm (the ack route)
  adds the id to `app.state.changed_alarms` after its commit, and the ticker publishes it on the next tick. With
  one publisher, two writers can never send the same alarm out of order.
- **`changed_alarms` is one set object for the whole process.** The ack route's dependency hands it the set
  when the request starts, and the id goes in after the commit, maybe after a tick. So the ticker empties the set
  in place and never assigns a new one: a new set would leave that id where nobody reads it, and the ack would
  never reach the other screens.
- **The ticker decides nothing.** Zone checks, alarm changes and picture saves happen in the pipeline. The ticker
  persists and publishes what is pending.
- **Sensor states travel in the picture.** A sensor that turns silent sends nothing, so the per-second step
  (`LiveState._step`) checks the sensors before it builds the picture, and every picture carries each sensor's
  state. The `tracks` event and both snapshot reads bring them; there is no `sensor` event. The ingest task logs
  each change after the line that caused it, from `live.take_sensor_changes()` (`sensor_silent` at WARNING,
  `sensor_booting` and `sensor_ok` at INFO), because the pipeline never logs. A clock start after a feed reconnect
  makes every sensor `ok`, and each one that was not gets its `sensor_ok`, so the log never says a sensor is still
  silent while the screen shows it `ok`.
- **A transient write failure keeps the change pending** and retries next tick, so a locked database never
  loses an alarm.
- **A permanent failure drops that one change**, logs it and counts it on `/api/health`. Retrying it forever
  would block every alarm queued behind it.
- **A failed step never stops the next.** If the read-back fails, the ids go back for the next tick and the
  picture still goes out. Otherwise a database problem would freeze the map and show the stale-feed banner while
  the sensor feed is fine.
- The loop around `tick` catches `Exception`, logs it and continues. `CancelledError` is not an `Exception`, so
  shutdown still works.

### Broadcaster (`runtime/broadcaster.py`)

One bounded queue per SSE client. Publishing never blocks: a client that can't keep up is dropped, and its
`EventSource` reconnects and re-snapshots.

```python
class Broadcaster:
    def __init__(self, max_queue: int = 64) -> None:
        self._clients: set[asyncio.Queue[str | None]] = set()
        self._max_queue = max_queue

    def subscribe(self) -> asyncio.Queue[str | None]:
        queue: asyncio.Queue[str | None] = asyncio.Queue(self._max_queue)
        self._clients.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[str | None]) -> None:
        self._clients.discard(queue)

    def publish(self, event: str, payload: BaseModel) -> None:
        message = f"event: {event}\ndata: {payload.model_dump_json()}\n\n"
        for queue in list(self._clients):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                self._drop(queue)

    def _drop(self, queue: asyncio.Queue[str | None]) -> None:
        self._clients.discard(queue)
        while not queue.empty():
            queue.get_nowait()
        queue.put_nowait(None)   # tells the stream to end
        logger.warning("sse_client_dropped")
```

```python
# api/routes/events.py
@router.get("/events")
async def events(broadcaster: BroadcasterDep) -> StreamingResponse:
    queue = broadcaster.subscribe()

    async def stream() -> AsyncIterator[str]:
        try:
            yield ": connected\n\n"                # proxies (the Next dev rewrite) hold headers until a byte
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    yield ": keep-alive\n\n"     # an idle stream still shows it is alive
                    continue
                if message is None:
                    return
                yield message
        finally:
            broadcaster.unsubscribe(queue)        # also runs when the client disconnects

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store, no-transform"})
```

No `Last-Event-ID` replay: a reconnecting client re-reads the snapshot instead.

- **`no-transform`**: a proxy that compresses the stream buffers it, and the browser receives nothing. The Next dev
  rewrite gzips by default (found in the browser; `curl` without `--compressed` doesn't show it) and honours this.
- **An SSE stream never ends by itself**, and uvicorn waits for open connections before it shuts down, before the
  lifespan can close anything. So uvicorn runs with `--timeout-graceful-shutdown 2` (Makefile, Dockerfile);
  without it every connected browser holds a reload or a `docker compose stop`.

## Serving the UI

The frontend is a Next.js static export: a folder of plain files (`index.html`, `404.html`, `_next/…`). The
Docker build copies it to `static_dir`, and the app serves it from the same process as the API.

```python
# main.py
app.include_router(api_router)   # /api/*

# Last: a mount at "/" catches every path the routes above did not match.
if settings.static_dir.is_dir():
    app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="ui")
```

- `html=True` serves `index.html` at `/` and the export's `404.html` for unknown paths.
- The mount is skipped when the folder is missing, so development (Next dev server) and API tests need no build.
- No CORS middleware: the browser only ever talks to this origin.

## Services and repositories

Request path: route → service → repository. Background path: ticker → service → repository.

- Both are stateless classes with `@staticmethod async` methods and a module-level singleton. The exception is
  `site`: it only reads two small files once at startup, with no DB, so its methods are sync.
- `session: AsyncSession` is the first parameter on every method that touches the DB.
- Services decide and raise. They never call `select()`, `session.get()` or `session.execute()`.
- Repositories own all DB access, return `X | None`, and never raise for "not found".
- After a write: `flush()` then `refresh()`. Never `commit()`: the session owner does.
- A route never receives `None`. The service raises first.

Both layers are thin here on purpose: most of the logic lives in `pipeline/`. They keep the platform's rule
that all DB access for a service sits in one place.

```python
# models/
class Alarm(Base):
    __tablename__ = "alarm"
    id: Mapped[str] = mapped_column(primary_key=True)
    zone_id: Mapped[str]
    object_id: Mapped[str]
    object_class: Mapped[str]
    opened_at_ms: Mapped[int]
    last_seen_at_ms: Mapped[int]
    closed_at_ms: Mapped[int | None]
    close_reason: Mapped[str | None]                     # left / lost / interrupted
    sensors: Mapped[list[str]] = mapped_column(JSON)     # every sensor that saw the object during the stay
    lat: Mapped[float]
    lon: Mapped[float]
    ack: Mapped["Ack | None"] = relationship(lazy="joined")   # always loaded with the alarm


class Ack(Base):
    __tablename__ = "ack"
    alarm_id: Mapped[str] = mapped_column(ForeignKey("alarm.id"), primary_key=True)  # one ack per alarm
    operator: Mapped[str]
    acked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    acked_at_ms: Mapped[int]
```

Acknowledging is idempotent: the first ack wins, a second one (another operator, a double click) gets the
existing ack back with 200. The race is settled by the database, not by a check-then-insert:

```python
class AlarmRepository:
    @staticmethod
    async def get_by_id(session: AsyncSession, alarm_id: str) -> Alarm | None:
        return await session.get(Alarm, alarm_id)

    @staticmethod
    async def insert_ack_if_absent(session: AsyncSession, ack: AckCreate) -> None:
        stmt = sqlite_insert(Ack).values(**ack.model_dump()).on_conflict_do_nothing(index_elements=[Ack.alarm_id])
        await session.execute(stmt)


class AlarmService:
    @staticmethod
    async def acknowledge(session: AsyncSession, alarm_id: str, operator: str, now_ms: int | None) -> Alarm:
        alarm = await alarm_repository.get_by_id(session, alarm_id)
        if not alarm:
            raise AlarmNotFoundError(f"Alarm {alarm_id} not found", alarm_id=alarm_id)
        if alarm.ack is None:
            if now_ms is None:   # no picture clock yet: the alarm's own last time
                now_ms = alarm.closed_at_ms if alarm.closed_at_ms is not None else alarm.last_seen_at_ms
            ack = AckCreate(alarm_id=alarm_id, operator=operator, acked_at=datetime.now(UTC), acked_at_ms=now_ms)
            await alarm_repository.insert_ack_if_absent(session, ack)
            await session.refresh(alarm, attribute_names=["ack"])
        return alarm
```

- **`apply_change` is an upsert** (`INSERT … ON CONFLICT DO UPDATE`). A change is the alarm's whole state, so the
  first one inserts the row and every later one overwrites what can change (last seen, closed time, reason,
  sensors, position). The ack table is not touched, so a change after an ack keeps it.
- **The picture clock is passed down as a number.** The routes read `live.now_ms` and pass it to the service,
  which imports nothing from the picture. It is `None` from process start until the first trusted line.
- **`list_current(session, now_ms)`**: every alarm except the closed and acknowledged ones that closed more than
  `history_window_s` before `now_ms`. With no clock, every closed and acknowledged alarm is left out.
- **An ack with no clock** takes the alarm's `closed_at_ms`, or its `last_seen_at_ms` if it is still open. The
  wall-clock `acked_at` is recorded as always.
- **`interrupt_open(session)`**: one `UPDATE … WHERE closed_at_ms IS NULL` that closes every open row as
  `interrupted` at `max(last_seen_at_ms, opened_at_ms)`; the lifespan runs it at process start.

A closed alarm can still be acknowledged: the object left, but the operator still has to say they saw it.
Closing never acknowledges, and acknowledging never closes. `GET /api/alarms` drops an alarm 15 minutes of picture
clock after it closed, once it is acknowledged.

The route does not publish. It hands the alarm id to the ticker **after** the commit, with a background task
(it runs after the response, and so after the session dependency has committed):

```python
@router.post("/alarms/{alarm_id}/ack")
async def acknowledge(alarm_id: str, body: AckRequest, session: DbSession, live: Live,
                      changed: ChangedAlarms, background: BackgroundTasks) -> AlarmOut:
    alarm = await alarm_service.acknowledge(session, alarm_id, body.operator, live.now_ms)
    background.add_task(changed.add, alarm.id)
    return AlarmOut.model_validate(alarm)
```

The acting operator's screen updates from the response. Every other screen gets the `alarm` event on the next
tick, at most a second later. Adding the id before the commit would let the ticker read the row too early and
publish it without the ack.

`body.operator` is the UI's signed-in demo user, trusted as sent. With real auth it would come
from the session, not the body.

## Database

### Engine (`db/engine.py`)

```python
def create_engine(database_url: str) -> AsyncEngine:
    engine = create_async_engine(database_url)

    @event.listens_for(engine.sync_engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")    # off by default in SQLite
        cur.execute("PRAGMA journal_mode=WAL")   # readers don't block the writer
        cur.execute("PRAGMA busy_timeout=5000")  # wait 5s on a lock instead of failing
        cur.close()

    return engine


async def check_connection(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
```

No migrations: `create_all` in the lifespan. Two writers at most (ticker, ack route), both short: WAL plus
`busy_timeout` is enough.

`create_all` makes missing tables but never changes an existing one, so the lifespan runs
`check_schema(engine, Base.metadata)` right after it. It compares each table's column names in the database
with the model's; on a difference it raises `SchemaMismatchError` and the app refuses to start, with a message
that names the table, the columns that differ, and the fix: delete the file, `make clean` in development,
`make reset` for Docker. Without it, a file from before `close_reason` and `sensors` would fail on its first
query with a raw `no such column`. `db/` does not import `models/`, so the metadata is passed in.

### Two ways to own a transaction (`db/session.py`)

**Requests**: one transaction per request. `get_db_session` yields a session, commits after the route returns,
and translates driver errors:

| SQLAlchemy | Raised as | Status |
|---|---|---|
| `OperationalError` (incl. `database is locked`) | `DatabaseConnectionError` | 503 |
| `DBAPIError` (anything else, incl. `IntegrityError`) | `DatabaseError` | 500 |
| `ServiceError` / `RequestValidationError` | re-raised unchanged | — |

There is no 409 mapping because no request can hit a constraint: the ack uses `ON CONFLICT DO NOTHING`, and the
ticker's writes go through `transaction()`, not through this dependency.

```python
async def get_db_session(request: Request) -> AsyncGenerator[AsyncSession, None]:
    session = request.app.state.session_factory()
    try:
        yield session
        await session.commit()
    except OperationalError as e:
        await session.rollback()
        logger.exception("database_operational_error")
        raise DatabaseConnectionError("Database connection or operational error") from e
    except DBAPIError as e:
        await session.rollback()
        logger.exception("database_api_error")
        raise DatabaseError("Database API error") from e
    except (ServiceError, RequestValidationError):
        await session.rollback()
        raise
    except Exception:
        await session.rollback()
        logger.exception("database_session_error")
        raise
    finally:
        await session.close()


DbSession = Annotated[AsyncSession, Depends(get_db_session, scope="function")]
```

`scope="function"` runs the commit before the response is sent. With the default scope, a 200 can go out
before a failed commit.

**Background tasks**: no request, so no dependency. The ticker opens its own transaction:

```python
@asynccontextmanager
async def transaction(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with session_factory() as session, session.begin():   # commits on exit, rolls back on error
        yield session
```

Don't catch SQLAlchemy errors in services or repositories; the session owner does.

## Exceptions

Three levels: base → category → service-specific.

```python
# exceptions/base.py
class ServiceError(Exception):
    status_code = 500
    error_code = "INTERNAL_ERROR"

    def __init__(self, message: str, **context):
        self.message = message
        self.context = context  # goes to logs and to the response's `details`
        super().__init__(message)


class NotFoundError(ServiceError):       status_code = 404; error_code = "NOT_FOUND"
class ValidationError(ServiceError):     status_code = 422; error_code = "VALIDATION_ERROR"
class DatabaseError(ServiceError):       status_code = 500; error_code = "DATABASE_ERROR"
class DatabaseConnectionError(DatabaseError): status_code = 503; error_code = "DATABASE_CONNECTION_ERROR"
```

```python
# services/alarms/exceptions.py
class AlarmNotFoundError(NotFoundError):
    error_code = "ALARM_NOT_FOUND"
```

- A service exception sets only `error_code`. The status comes from its category.
- `error_code` is SCREAMING_SNAKE_CASE.
- Context goes in as kwargs: `AlarmNotFoundError("...", alarm_id=alarm_id)`.
- **The pipeline never raises on bad data.** A malformed or implausible message is counted and skipped (or
  repaired); it never reaches the exception handlers. Exceptions are for API callers.

## Error handling (`exceptions/handlers.py`)

Registered in `main.py`, most specific first:

1. `ServiceError` → `ErrorResponse {error, message, details}` with `exc.status_code`. 5xx logs with
   `logger.exception`, 4xx with `logger.warning`, both passing `exc.context` via `extra=`.
2. `RequestValidationError` → 422 with `[{field, message}]`.
3. `Exception` → catch-all: log the traceback, return a generic 500 that hides the cause.

```python
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(ServiceError, service_exception_handler)
app.add_exception_handler(Exception, global_exception_handler)
```

## Logging

Stdlib, one logger per file:

```python
logger = logging.getLogger(__name__)
logger.info("alarm_opened", extra={"alarm_id": alarm.id, "zone_id": alarm.zone_id})
```

- Event names are snake_case; data goes in `extra`, never in an f-string. `setup_logging()` (`app/logs.py`) once in
  `main.py`: the stdlib default format plus the `extra` fields as `key=repr(value)`
  (`WARNING:app.runtime.ingest:sensor_silent sensor='tower-e' since_ms=…`), which the default format would drop.
  repr, because some values come from requests (an alarm id from the URL): a newline in one is escaped, so it
  cannot start a forged log line.
- **No per-message logs at INFO.** At ~50 msg/s they bury everything else. Data-quality events (bad line,
  repaired swap, duplicate, superseded revision, unknown sensor) increment counters on `LiveState`; `/api/health` exposes them and
  the ticker logs a `pipeline_stats` summary every 60 s.
- Log state changes, not states: `alarm_opened`, `alarm_closed`, `sensor_silent` (WARNING), `sensor_booting`,
  `sensor_ok`, `stream_disconnected`. The three sensor events come from the ingest task, with `sensor` and
  `since_ms` in `extra`.

## Testing

pytest + pytest-asyncio.

- **Pipeline stages**: unit tests with hand-written messages for each data issue in `data-notes.md`
  (swapped lat/lon, duplicate with the broken copy first, `rev: 1`, track ID reuse, the zone hole, the buffer).
- **Replay end-to-end**: feed `data/replay.txt` through `LiveState` in arrival order, synchronously: no HTTP, no
  sleeping. The saves: 900 kept at the end, 1 s apart, the newest the live picture; each second still kept equals a
  plain-value copy (`dataclasses.asdict`) taken at the step that built it, also on 899–907 s, where `tower-s`
  delivers late. Assert exactly 8 alarms against the "alarm (s)" column of the intrusions table in `data-notes.md`
  (zone, class, opened and closed second exactly, not within a tolerance, close reason, and the step each was
  raised on, 2 s after it opened): seven close as `left`, the 538 s person as `lost`.
  Assert none for the hovering drone, the grazing drone, or any `unknown`, `bird` or `vehicle`.
  Assert exactly seven sensor changes (`rf-2` silent at 455 s, booting at 456 s, ok at 458 s; `tower-s` silent at
  905 s, ok at 908 s; `tower-e` silent at 1116 s, ok at 1156 s), the same seven for the log, `tower-e` ok in the
  saved picture at 1100 s and silent in the one at 1130 s, and `unknown_sensor` at 0.
- **Sensor monitor**: `test_sensors.py` calls `SensorMonitor` by hand: silent at exactly 5,000 ms, since its last
  message; booting and ok since the checking step; a sensor never heard; an unknown name (`unknown_sensor`);
  a `sensor` field that is not text.
- **Constructed input**, for cases the recording does not contain: two intruders in one zone; one object in two
  zones; a stay under 3 s; one detection alone, and a check with no new detection; a feed that starts over; a
  return within 5 s and one after the close; an object lost inside a zone; an object that leaves
  and ends within 5 s (closes as `left`); a drone with no RF; the only sensor on an intruder going silent (silent at
  5 s, the object ends at 10 s, the alarm closes as `lost`); a restart with an alarm open. For sensor states: a hole
  in the whole feed (nobody turns silent while the clock is stopped; after an 8 s hole every sensor is silent for one
  step), a feed reconnect (every sensor `ok` again, logged for each that was not), lines that are not kept still count as messages, and a line is
  stamped with the clock it moved.
- **Services / API**: in-memory SQLite with one shared connection, `APP_INGEST_ENABLED=false`. Service tests use
  a `session_factory` fixture without the app; route tests call the app with
  `httpx.AsyncClient(transport=ASGITransport(app))` and set the picture clock by ingesting a heartbeat.
- **Ticker**: a hand-built `State` (live state, session factory, broadcaster, `changed_alarms`) and `await tick(state)`.
- **Restart**: the lifespan run twice on one database file; and once on a file with the old `alarm` table, which
  it refuses.

```python
engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
```
