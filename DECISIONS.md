# Decisions

What I chose where the brief left it open, and why. The entries follow the data: from sensor detections to objects, to alarms, to the operator's screen.

- The exact rules: [`docs/architecture.md`](docs/architecture.md)
- The evidence from the recording: [`docs/data-notes.md`](docs/data-notes.md)

## Summary

| # | Open point | Decision |
|---|---|---|
| 1 | How tracks become one object | A new sensor track joins the nearest object of its class within 150 m (drone, bird) or 50 m (the rest), one track per sensor. The position is a mean weighted by each detection's stated error. |
| 2 | Which clock is "now" | The latest timestamp from a sensor with a trusted clock. `rf-2` is not trusted. |
| 3 | A sensor goes silent | Silent after 5 s with no message. Shown in the top bar and on the map. No alarm. |
| 4 | What one alarm is | One object in one zone for one stay. |
| 5 | Which objects raise an alarm | The classes in the zone's list. One sensor is enough, and a drone needs no RF. `unknown` never alarms. |
| 6 | When an alarm opens | After 3 checks in a row inside the zone, one per second, each with a new detection. |
| 7 | When an alarm closes | "Left" after 5 consecutive seconds outside, "lost" when the object disappears inside. A return is a new alarm. |
| 8 | Acknowledging a closed alarm | Same as an open one. A closed alarm stays in the list until acknowledged. |
| 9 | Open alarms after a restart | They close as "interrupted". An intruder still in the zone raises a new alarm. |
| 10 | The picture at T | What the system knew at T: one saved picture per second, never rewritten. |
| 11 | How times are shown | Site local time with its UTC offset. |

## From detections to a picture

### How tracks from several sensors become one object

The brief alarms on "an object". Each sensor already follows what it sees: its detections of one thing carry the same track ID, so one detection to the next needs no matching. What the feed does not say is which tracks from different sensors are the same thing. There are 906 tracks.

**Decision.** Two steps.

1. **Which tracks are the same thing: nearest neighbour with a gate.** This runs once per track, when a sensor starts reporting something new. The track joins the nearest live object of the same class that has no track from that sensor yet, if that object is within 150 m (drone, bird) or 50 m (person, vehicle, unknown). Otherwise it starts a new object. The track then stays with that object until it ends, 10 s after its last detection. The gate is the distance between two sensors' views of one thing, never between two detections of one track.
2. **Where the object is: a mean weighted by each detection's error ellipse.** A tower states its error in range and in bearing, so its ellipse is long along its line of sight and narrow across it. An RF sensor states one radius, a circle. The position is the weighted least-squares mean of the tracks updated in the last 3 s, each weighted by the inverse of its ellipse. With no track that recent, the object keeps its last position.

**Why.**

- **The gates.** A tower knows direction well and distance poorly: its range error is about 10 m for a person and about 30 m for a drone. Two towers look from different directions, so their positions for one thing land far apart. Two sensors place the same drone up to 142 m apart and the same person up to about 30 m apart. Different drones never come within 660 m, and the nearest other person a track could have joined was more than 250 m away. So 150 m and 50 m each sit between. A 30 m ground gate already splits one person in two.
- **Matching once, one track per sensor.** Two people pass within 2.5 m of each other, closer than two sensors' views of one person. Distance alone cannot separate them. This rule does: a tower that sees two people has two tracks, and the second cannot join the object that holds the first.
- **The weighting.** A tower knows direction to about 1 m, so its position is good across its line of sight and poor along it. With the weighting, each of the 8 intrusions is one unbroken stay in its zone. A plain mean breaks them into 14–19.

### Which clock drives the picture

"Live" and "the last 15 minutes" need a "now". The six sensor clocks do not agree, and a recording cannot use the server clock: its timestamps are in another month, and at `--speed 10` it runs ten times faster.

**Decision.** "Now" is the latest timestamp received from a sensor with a trusted clock. `rf-2` is named untrusted in a setting: its detections are used, and its timestamps never move the clock. Zones and alarms are checked once per second of this clock. One broken sensor clock can move it by at most 60 s: a timestamp further ahead is dropped, and the clock only starts once two trusted sensors agree within 60 s.

**Why.** `sensors.json` marks `rf-2`'s clock "not verified", and the data agrees: it runs 2–3 s ahead of the others. With `rf-2` moving the clock, the clock stood still on 354 of 1,197 one-second reads and jumped 2 s on 352. Without it, the clock advanced by about 1 s on all 1,197. Checking in feed time also gives the same alarms at any replay speed and in tests.

**Cost.** If every trusted sensor stops, the clock stops with it, and the stale-feed banner shows that. On a real site "now" would be the server clock, synced to the same source as the sensors.

### What the operator sees when a sensor goes silent

The brief says nothing about sensor health. The feed has a heartbeat every 2 s per sensor, carrying its state (`ok` or `booting`), and three silences: 6 s (`rf-2`), 8 s (`tower-s`) and 45 s (`tower-e`).

**Decision.** A sensor is silent when no message of any kind has arrived from it for 5 s. While a sensor is silent or booting, the Sensors pill in the top bar turns amber and lists it with the time since when, and its marker on the map changes. A sensor fault raises no alarm and needs no acknowledgement.

**Why.** The longest normal gap between two messages from one sensor is 2.3 s, so 5 s raises no false flag and catches all three silences. For `tower-e` the flag comes up 5 s before the 9 objects only it could see, 6 of them people, leave the map. For the next 36 s the map shows empty ground where those 6 people are walking, and the flag is what tells the operator. No zone goes unwatched: by the ranges in `sensors.json`, each zone stays in range of at least two sensors with any one sensor out.

**Not chosen.** A sensor fault as an alarm to acknowledge: it would add 3 alarms to the 8 real ones. On a real site I would raise one after a longer silence.

## Alarms

### What one alarm is

The brief says what an alarm tells the operator. It does not say what counts as one: a detection, an object or a zone.

**Decision.** One alarm is one object in one zone for one stay. It carries the object's id and class, the zone, when it opened, the object's position, when and how it closed, and the sensors that saw the object during the stay.

**Why.** Each alarm is one thing in one place, acknowledged by itself. Two intruders in the same zone are two alarms. A drone that crosses `north-approach` and then enters `restricted-core` raises a second alarm when it reaches the more sensitive zone. This depends on correlation: an object split in two would alarm twice. On the recording the 8 intrusions give 8 alarms.

**Not chosen.** One alarm per object: an operator who acknowledged the drone in `north-approach` gets nothing new when it enters the core. One alarm per zone: a second intruder in a zone already in alarm raises nothing.

### Which objects raise an alarm (`unknown` class, drones seen only by the towers)

Each zone lists the classes it alarms on. The brief does not say what to do with an object the cameras cannot classify, or with a drone that only the towers see.

**Decision.** An object raises an alarm when its class is in the zone's list, whichever sensors see it. One sensor is enough, and a drone needs no RF signal. The alarm shows which sensors saw the object, so the operator can weigh it. `unknown` and `bird` objects are drawn on the map and raise no alarm.

**Why.**

- **`unknown`.** The zone file is the site's own statement of what matters, and no zone lists `unknown`. Alarming on it would add 18 alarms to the 8 real ones in 20 minutes. Those objects do not behave like intruders: all 192 live 39 s or less, and the ones inside a zone appear there, drift 2–24 m and vanish.
- **Drones without RF.** 2 of the 5 drone intrusions have no RF signal. Three towers call each a drone, and they fly at 16.5 and 18.1 m/s, like the drones RF does see and faster than any bird (13.8 m/s at most). Requiring RF would miss both.

**Not chosen.** A second, low-priority list for `unknown` or for drones without RF: a drone flying with its radio off is the more serious case, and it would sit where the operator looks last.

### When an alarm opens

"Enters a zone" could mean the first position inside, or the moment the system is sure. The brief prices both mistakes: a needless alarm costs the operator's trust, a missed intrusion costs the site.

**Decision.** Each zone is checked once per second. An alarm opens after 3 checks in a row that find the object inside, each with a detection newer than the last one counted. Its "since" time is the first of them. A check with nothing new is skipped: it neither counts nor starts the count again. A check that finds the object outside starts the count again. "Inside" is the zone as the site file gives it: with its buffer (75 m on `north-approach`, none on the other two) and without its hole.

**Why.** With every sensor working, the wait changes nothing: the 8 intrusions last 17–93 s and open one alarm each. The wait is for reduced coverage, which the recording has (`tower-e` is silent for 45 s). I re-ran each case with fewer sensors: 57 runs with two of its sensors and 33 with one. With two sensors, opening on the first check gives 17 false alarms from the two drones that only come near a zone, and waiting for 3 gives none. No real intrusion is missed in any of the 90 runs.

**Why a new detection each time.** A detection keeps its object on the map for 3 s. Counting those seconds alone, one stray detection inside a zone would pass all three checks and open an alarm.

**Cost.** 2 s of delay, about 36 m for a drone at 18 m/s. With only one or two sensors on the object, 1–2 s more, because a second with no new detection does not count. A stay under 3 s raises nothing, and neither does a single detection.

**Assumption: the hole stays open.** A drone hovers for 80 s in the hole of `restricted-core` and raises no alarm, because the site file leaves the hole out of the zone. If the site wants this alarmed, the change is in `site.geojson`, not in code.

### When an alarm closes, and what happens on re-entry

The brief never says when an alarm ends, or whether an object that comes back is the same alarm.

**Decision.** An alarm closes in one of two ways, and it stores which.

- **Left.** The object has been outside the zone for 5 consecutive seconds. The closed time is the first of them, and a return within the 5 s keeps the same alarm.
- **Lost.** The object disappears (10 s with no detection) with its last known position inside the zone.

After a close, a return is a new alarm with its own acknowledgement. The object id links the two.

**Why.**

- **Two endings.** Seven of the 8 stays end with the object leaving. One ends with a person vanishing inside `restricted-core`, when all four towers lose them. Those endings call for different reactions, so the alarm says which one happened.
- **The 5 s hold.** Under reduced coverage the position wobbles across the zone edge. In the same 57 two-sensor runs, closing on the first second outside splits 4 into several alarms, and the 5 s hold splits none. Each split is a new unacknowledged alarm for an intrusion the operator has already handled.
- **A return is a new alarm.** The old one may already be acknowledged. Reopening it would either hide the return or wipe the acknowledgement.

**Cost.** An alarm shows as open for 5 s after the object has gone. Its recorded closed time is still the second it left.

### Acknowledging an alarm that is already closed

The brief says an acknowledgement records who and when. It does not say what happens when the object has gone before anyone acknowledged.

**Decision.** A closed alarm is acknowledged the same way as an open one. Closing never acknowledges, and acknowledging never closes. A closed alarm stays in the list until it is acknowledged. Once closed and acknowledged, it leaves the list 15 minutes after it closed. The list has three groups: unacknowledged alarms, open or closed, oldest first; then acknowledged alarms still open, oldest first; then acknowledged and closed ones, latest closed first.

**Why.** Five of the 8 alarms are open for under 30 s (all drones), so an operator who takes half a minute acknowledges a closed alarm more often than an open one. A drone that crossed the core for 19 s is something the operator has to see, and the acknowledgement is the record that they did. Among unacknowledged alarms, open does not rank above closed, because the person lost inside `restricted-core` is a closed alarm and the most serious of the 8. The 15 minutes match the timeline, so the operator can still look at what happened.

**Not chosen.** Acknowledging automatically on close: the five short crossings would clear themselves with nobody having looked.

### Open alarms after a restart

Alarms and acknowledgements are in SQLite and survive a restart. Objects are in memory and do not, so an alarm open at the restart points at an object that no longer exists. A feed reconnect does the same, because the picture starts fresh.

**Decision.** When the picture starts fresh, every open alarm closes with a third reason, "interrupted", at its last seen time. Acknowledgements are kept. Nothing is re-attached: an intruder still in the zone passes the opening rule again and gets a new alarm.

**Why.** An alarm left open would claim something is in the zone now, at a position that no longer updates. Closing it as "lost" would say the sensors lost the intruder, when it was the system that stopped watching. I cut the recording at two points inside each of the 8 intrusions and started from there: in all 16 runs the alarm is raised again 2–3 s after data returns.

**Cost.** One more acknowledgement per intrusion open at the restart. A process restart also empties the timeline, because the saved pictures are in memory. So does a feed that starts over, such as a restarted replay server: its clock goes back, the saved pictures are another run's, and they are dropped.

**Not chosen.** Re-attaching the old alarm to the first object of the same class that enters the zone: it saves one acknowledgement, and it can hand an acknowledged alarm to a different intruder.

## What the operator sees

### What "the picture at T" means on the timeline

The brief asks for "what the picture was at any moment in the last 15 minutes". That could mean what the system knew at that moment, or what it knows now about that moment.

**Decision.** The picture at T is what the system knew at T. One picture is saved per second (objects with their positions, sensor states) and never rewritten. The last 900 are kept (15 minutes). On the map an object is marked as in alarm at T when an alarm on it covers T. The alarm list stays live while the operator looks back.

**Why.** The saved pictures are the ones the alarms were decided on, so the map at T agrees with the alarm list. Late data is rare: 110 of 58,620 detections arrive more than 1 s late, and rebuilding would change 9 seconds of 1,200. The list stays live so a new alarm is never hidden while the operator looks at the past.

**Not chosen.** Rebuilding the picture from every detection stamped up to T: it needs the raw detections kept and correlation run again on each request, and it trusts every sensor's timestamp, `rf-2`'s included.

### How times are shown across the DST change

The site is in `Europe/Berlin`, and the recording crosses the autumn clock change: 600 s in, the local clock goes from 02:59:59 back to 02:00:00.

**Decision.** Every time is stored and sent as UTC and shown in site local time with its UTC offset: `02:59:15 GMT+2`, `02:00:48 GMT+1`. The zone comes from `sensors.json`, never from the browser. Sorting and durations use the UTC value.

**Why.** Five alarms open before the change and three after. In plain local time the fuel-store alarm opens at 02:59:15 and closes at 02:00:48, 93 s later, and the list reads out of order. The offset on each time explains both. I kept local time because the operator talks to people on site in local time.

**Not chosen.** UTC only: always in order, but a guard on site would have to convert every time. Zone names (CEST, CET): the browser picks them by language, so a German one shows MESZ and MEZ.

## System

- **Backend in Python (FastAPI).** The work is stream processing and alarm logic: clean, dedup, correlate, check zones, debounce. None of it needs a particular language, and Node would handle this load just as well (~50 msg/s, 500 at `--speed 10`). I chose Python because it is the backend I write and debug fastest. The cost is two languages in one repo, with the API types mirrored by hand between Pydantic and TypeScript.
- **Frontend in Next.js, exported as static files.** Next.js is the framework I use in production. One operator screen needs no server rendering, so the build is plain files and no Node server runs on site.
- **One process, one origin.** FastAPI serves the UI and the API. No CORS, nothing between the browser and the SSE stream, and an offline site has one container to load and restart.
- **Alarms and acks in SQLite; the 15-minute history in memory.** Acks are the operator's record and must survive a restart. The cost: a restart empties the timeline, including the 15 minutes before it. On a real site I would persist that window.
- **SSE for server → client, REST for acks.** Almost all traffic is pushed. The ack needs a clear result and is idempotent: the first ack wins. On reconnect the client reloads a snapshot. One gap is known: an event that arrives during the reload can be overwritten by the older response ([`docs/architecture.md`](docs/architecture.md#connection-flow)).

## What I did not verify

What I would check before trusting this on a real site.

### The data

- **Thresholds come from one recording.** The waits, the correlation gates and the 5 s silence limit are tuned on `data/replay.txt`. Another site, weather or traffic pattern may need different values.
- **No independent ground truth.** The recording does not say which tracks are the same object or which intrusions really happened. The intrusion table in `docs/data-notes.md` §D is my own reading of the data, so tests built on it check the code against that reading.
- **Reduced coverage is simulated.** I tested the 3 s and 5 s waits by removing sensors from the recording's own cases. Real partial coverage (weather, a blocked view) may behave differently.

### Cases the recording does not contain

Only tests with constructed inputs cover these.

- **Two intruders in one zone, and one object in two zones.**
- **Re-entry, and an intruder lost then found.** No object returns to a zone after its alarm closed. A person found again more than 10 s after being lost is a new object and a new alarm, and nothing links the two.
- **A sensor going silent, or data arriving late, during an intrusion.** The three silences and the one backlog all fall outside the intrusions.
- **Sensors disagreeing on class.** Correlation requires the same class, so a drone that one tower calls a bird would become two objects, and only one would alarm. An object's class never changes: an `unknown` that becomes a `person` stays `unknown`.
- **A sensor re-tracking an intruder within 10 s.** A new track ID from the same sensor starts a second object and a second alarm.
- **A delivery backlog longer than 10 s.** The worst here is 8.4 s. A longer one would close alarms as "lost" for objects a sensor is still tracking.
- **A real restart.** I simulated it by cutting the recording, not by restarting the running system, and did not measure how long the backend takes to come back.
- **The spring clock change.** The recording has only the autumn one.

### Questions for the site

- **The hole in `restricted-core`.** A drone can hover in it with no alarm. I would ask whether the hole is meant to be open to drones.
- **Objects the cameras cannot classify.** `unknown` never alarms. I would keep these objects on record and measure how often an intruder starts as `unknown` before trusting the rule. The next step is to alarm on behaviour: an `unknown` that stays inside a zone longer than a limit. Not built.
- **Alarms nobody acknowledges.** A closed alarm stays in the list until acknowledged, so on an unattended screen the list grows by 24 an hour at this recording's rate. A real site needs a handover or escalation rule. Not designed.

### Before a real deployment

- **The clock.** "Now" should be the server clock synced to the site's PTP source, with each sensor's offset measured against it. Here the untrusted sensor is named by hand, and a tower clock drifting by less than 60 s would go unnoticed. Worse, one timestamp up to 60 s ahead from a trusted sensor moves the clock there. Every other sensor's detections then count as up to 60 s old: the tracks expire and the map stays empty until the other sensors catch up. Two sensors have to agree to start the clock, and the same rule should hold for every advance: the clock as the second-latest trusted time, so no sensor moves it alone. Not built. `acked_at`, the audit record, is the server's wall clock and needs the same sync on an offline site.
- **Operator identity.** There is no login: the UI opens as a fixed demo user (`lib/operator.ts`), and the backend trusts the name sent with each ack. A real site needs authentication that works offline, with the operator taken from the session.
- **Downtime.** An intruder who leaves while the system is down leaves an "interrupted" alarm and no record of leaving.
- **Coverage.** "No zone goes unwatched" uses the nominal ranges in `sensors.json`. I did not check terrain or line of sight.
- **Load.** Tested at ~50 msg/s and with `--speed 10`. More sensors or a busier site is untested.
- **Browsers.** Checked in Chromium only, with a mouse and the keyboard. Firefox, Safari and touch input were not tried. Local times are formatted by the browser, so an old one on an offline site could apply out-of-date zone rules.
