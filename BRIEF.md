# Challenge: Live site picture

Our product helps security operators protect sites from drones and intruders. In this challenge
you build a small version of its core loop: sensor data comes in, the system decides what matters,
and an operator sees it and acts.

**AI coding tools are allowed and expected.** Use whatever you normally use. We'll spend the
follow-up interview going through *your* code with you, so make sure you understand what you
submit.

**Scope it yourself.** A smaller thing you understand is worth more than a bigger one you don't.

## What you get

| File | What it is |
|---|---|
| `replay_server.py` | Replays a recorded 20-minute sensor feed as if it were live. Python 3.9+, no dependencies: `python3 replay_server.py`, then read `http://127.0.0.1:8700/stream`. `--speed 10` plays it 10× faster. |
| `data/replay.txt` | The recording the server plays: one message per line, as `<arrival seconds>⇥<message>`. You may read it directly for tests. |
| `data/site.geojson` | The site's zones: where alarms apply, which object classes they apply to, and an optional buffer in metres around each zone. |
| `data/sensors.json` | The sensors: four thermal camera towers and two RF detectors. |

Messages are JSON. The two types are `detection` (a sensor saw something) and `status` (a sensor heartbeat).
The fields are what you see in the data; there is no other documentation, just as there often isn't on site.

## Terms

- **Zone**: an area of the site where some kinds of objects are not allowed. Each zone in
  `site.geojson` lists the classes it alarms on, and may have a buffer: a band in metres around it
  that counts as part of the zone.
- **Alarm**: tells an operator that something needs their attention now: what it is, which zone,
  since when, and where it is. Operators work through alarms one at a time. An alarm that didn't need
  raising costs their attention and, over time, their trust in the system. An intrusion that raises
  no alarm costs the site.
- **Acknowledge**: the operator saying "I have seen this and I'm dealing with it". It records who and
  when. It doesn't make the object go away.

## What to build

1. **A service** that consumes the live stream and raises an **alarm** when an object of an alarmed
   class enters a zone (including its buffer).
2. **A web UI** for an operator, showing:
   - a live map of what is on site, and the zones;
   - the list of alarms, which the operator can **acknowledge**;
   - a timeline to look back at what the picture was at any moment in the **last 15 minutes**.

Any language, framework and storage. It must start with one documented command (Docker Compose is fine).

## What to hand in

- The repository.
- `DECISIONS.md`: the decisions you made and why, especially where the brief was vague.
- A section headed **What I did not verify**: what you'd check before trusting this on a real site.
- Optional: your AI session transcripts. They don't count against you.

## The interview

About 90 minutes on your code: a walk-through, some "what if" questions, a small live change,
and reviewing a short diff together. No trick questions about trivia.
