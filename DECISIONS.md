# Decisions

What I chose where the brief left it open, and why. Evidence from the data: [`docs/data-notes.md`](docs/data-notes.md).
How the system is built: [`docs/architecture.md`](docs/architecture.md).

## Business logic

Each entry: what the brief left open, what I chose, why, and the alternative I rejected. Filled in as the logic
is built.

### What one alarm is

### When an alarm opens

### When an alarm closes, and what happens on re-entry

### Which objects raise an alarm (`unknown` class, drones seen only by the tower)

### How detections from several sensors become one object

### Which clock drives the picture

### How times are shown across the DST change

### What "the picture at T" means on the timeline

### What the operator sees when a sensor goes silent

### Acknowledging an alarm that is already closed

### Open alarms after a restart

## System

- **Backend in Python (FastAPI).** The work is stream processing and alarm logic: clean, dedup, correlate, check zones, debounce. None of it needs a particular language, and Node would handle this load just as well (~50 msg/s, 500 at `--speed 10`). I chose Python because it is the backend I write and debug fastest. The cost is two languages in one repo, with the API types mirrored by hand between Pydantic and TypeScript.
- **Frontend in Next.js, exported as static files.** Next.js is the framework I use in production. One operator screen needs no server rendering, so the build is plain files and no Node server runs on site.
- **One process, one origin.** FastAPI serves the UI and the API. No CORS, nothing between the browser and the SSE stream, and an offline site has one container to load and restart.
- **Alarms and acks in SQLite; the 15-minute history in memory.** Acks are the operator's record and must survive a restart. The cost: a restart empties the timeline, including the 15 minutes before it. On a real site I would persist that window.
- **SSE for server → client, REST for acks.** Almost all traffic is pushed. The ack needs a clear result and is idempotent: the first ack wins. On reconnect the client reloads a snapshot; one known gap in that flow is described in [`docs/architecture.md`](docs/architecture.md#connection-flow).

## What I did not verify

Domain:

- **Thresholds come from one recording.** Debounce and correlation settings are tuned on `data/replay.txt`.
  Another site, weather or traffic pattern may need different values.
- **No independent ground truth.** The recording does not say which tracks are the same object or which intrusions really happened. The intrusion table in `docs/data-notes.md` §D is my own reading of the data, so tests built on it check the code against that reading.
- **A sensor clock that is wrong from the start.** A `ts` more than 60 s ahead of the picture clock is dropped and counted (`future_ts`), so one broken sensor clock cannot carry the clock away. The first message of a connection sets the clock unchecked, so a broken clock in that message would still do it, until the next reconnect. The recording has neither case.
- **Load beyond this site.** Tested at ~50 msg/s and with `--speed 10`. More sensors or a busier site is untested.

Site and infrastructure:

- **Server clock on an offline site.** `acked_at` is the server's wall clock and is the audit record. Without internet NTP the server has to sync to a site time source (the towers already have a PTP grandmaster). Not checked.
- **Operator identity.** The operator name is typed into the UI and trusted by the backend. A real site needs authentication that works offline (local accounts or an on-site identity provider), with the operator taken from the session.
