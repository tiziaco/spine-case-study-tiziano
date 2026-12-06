# Decisions

What I chose where the brief left it open, and why. Evidence from the data: [`docs/data-notes.md`](docs/data-notes.md).
How the system is built: [`docs/architecture.md`](docs/architecture.md).

## Business logic

Each entry: what the brief left open, what I chose, why, and the alternative I rejected.

### What one alarm is

**Left open.** The brief says what an alarm tells the operator (what it is, which zone, since when, where) but not what counts as one: a sensor detection, an object, or a zone.

**Chosen.** One alarm is one object in one zone for one stay. It carries the object's id and class, the zone, when it opened, the object's position while it is open, when it was last seen, when and how it closed, and which sensors saw the object during the stay. The object id links the alarms of an object that crosses several zones.

**Why.** Each alarm is one thing in one place, acknowledged by itself. Two intruders in the same zone are two alarms. A drone that crosses `north-approach` and then enters `restricted-core` raises a second alarm when it reaches the more sensitive zone, and its path across the site reads from the alarm list. This depends on correlation: an object split in two would alarm twice. On the recording no drone or person is split, and the 8 intrusions give 8 alarms.

**Rejected.** One alarm per object whatever the zone: an operator who acknowledged the drone in `north-approach` gets nothing new when it enters the core. One alarm per zone: a second intruder in a zone already in alarm raises nothing.

### When an alarm opens

**Left open.** "Enters a zone" could mean the first position inside, or the moment the system is sure. The brief prices both mistakes: a needless alarm costs the operator's trust, a missed intrusion costs the site.

**Chosen.** An alarm opens when an object's fused position has been inside the zone (buffer included, hole excluded) on 3 consecutive one-second checks. Its opened time is the first of those seconds. A second without a fresh position does not count as inside.

**Why.** With every sensor working the wait makes no difference: the 8 real intrusions last 17–93 s and open one alarm each whether I wait 1, 2, 3 or 5 s. The wait is for reduced coverage, which the recording has (`tower-e` is silent for 45 s). I re-ran each case with only two of its sensors: opening on the first second gives 17 false alarms from the two drones that only come near a zone, and waiting 3 s gives none. No real intrusion is missed in any of the 90 reduced runs. The cost is 2 s, about 36 m for a drone at 18 m/s, and a stay under 3 s raises nothing. The 2 s count from the moment the fused position enters. A single sensor can report "inside" earlier: the fused position enters 0–10 s after the first one does. The gap is largest for the person at `fuel-store` (545 s against 555 s), and in those 10 s only 7 detections were inside, where three towers seeing the person inside throughout would give about 30.

**Rejected.** Opening on the first second: with one sensor left, the hovering drone alone raises 8 false alarms on average. Waiting 5 s: 4 s late, and it misses the 809 s drone when only one tower sees it.

**Assumption: the hole stays open.** At 1011–1089 s a drone hovers for 80 s in the hole of `restricted-core`, 35 m from its edge, and never comes closer than 16 m to the zone. It raises no alarm, because the site file leaves the hole out of the zone. It also appears and disappears inside the hole without ever crossing the zone, which an operator would find suspicious. I kept the rule and added no hidden margin: if the site wants this alarmed, the change is in `site.geojson` (close the hole, or give it its own zone), not in code. The drone stays on the map throughout. The drone passing 13.5 m outside the `north-approach` buffer at 1023–1045 s raises no alarm either.

### When an alarm closes, and what happens on re-entry

**Left open.** The brief says what opens an alarm and that acknowledging one does not make the object go away. It never says when an alarm ends, or whether an object that comes back is the same alarm.

**Chosen.** An alarm closes in one of two ways, and it stores which. *Left*: the object's position has been outside the zone on 5 consecutive one-second checks. The closed time is the first of those seconds, and a return within the 5 s keeps the same alarm. *Lost*: the object ends, 10 s after its last detection, with its last known position inside the zone. Until then the alarm stays open at that position. An object last seen outside the zone that ends before the 5 checks are complete closes as *left*, at its first second outside. A second without a fresh position counts as neither inside nor outside. After a close, a return is a new alarm: it has to pass the 3 s opening rule again and needs its own acknowledgement. The object id links it to the earlier one. A restart adds a third way to close, "interrupted" (see "Open alarms after a restart").

**Why.** Seven of the 8 stays end with the object leaving. One ends with a person vanishing: all four towers lose them at 590 s, still inside `restricted-core`. Those two endings call for different reactions, so the alarm says which one happened. "Lost" always means lost inside the zone: an object that was seen leaving and then dropped off the map has left. With every sensor working, any close rule gives 8 alarms. The 5 s hold is for reduced coverage, where the position wobbles across the zone edge (typically for 1 s, at most 8 s). I re-ran each intrusion with only two of its sensors: closing on the first second outside splits 4 of 57 into several alarms, and a 5 s hold splits none. With one sensor it is 10 of 33 against 1. Each split is a new unacknowledged alarm for an intrusion the operator has already handled. The cost: an alarm shows as open for 5 s after the object has gone. Its recorded closed time is still the second it left.

**Rejected.** Closing on the first second outside, for the splits above. A 10 s hold: it fixes the last split (a person seen by one tower, outside for 8 s mid-stay) and keeps every alarm open 10 s after the object has gone. Closing a lost object as "left": the person at 590 s would read as having walked out. Keeping a lost alarm open until acknowledged: closing would depend on the operator, and closed and acknowledged are separate states here (a closed alarm stays in the list until acknowledged). Reopening the old alarm on return: it may already be acknowledged, so reopening either hides the return or wipes the acknowledgement.

### Which objects raise an alarm (`unknown` class, drones seen only by the tower)

**Left open.** Each zone lists the classes it alarms on. The brief does not say what to do with an object the cameras cannot classify, or with a drone that only the towers see.

**Chosen.** An object raises an alarm when its class is in the zone's list, whichever sensors see it. One sensor is enough, and a drone needs no RF signal. The alarm shows the sensors that have seen the object during the stay, so a drone with no RF reads as such in the alarm list. `unknown` and `bird` objects are drawn on the map and raise no alarm.

**Why.** The zone file is the site's own statement of what matters, and no zone lists `unknown`. Alarming on it anyway would add 18 alarms to the 8 real ones in 20 minutes. Those objects do not behave like intruders: all 192 live 39 s or less, and the ones inside a zone appear there, drift 2–24 m and vanish. For drones, 2 of the 5 intrusions (674 s and 809 s) have no RF signal. Three towers call each a drone, and they fly at 18.1 and 16.5 m/s, like the drones RF does see (16.5–19.8 m/s) and faster than any of the 121 birds (13.8 m/s at most). RF and cameras together are the stronger signal, so the alarm says which sensors it rests on and the operator can weigh it.

**Rejected.** Alarming on `unknown`: two of three alarms would be noise, and the operator would stop trusting the list. A second, low-priority list for `unknown` or for drones without RF: a drone flying with its radio off is the more serious case, and it would sit where the operator looks last. Requiring RF for a drone alarm: misses 2 of 5 drone intrusions. Requiring two sensors at entry: it removes no false alarm in the recording, because no object seen by one sensor enters a zone, and it would miss every intrusion while only one sensor has a view (`tower-e` is silent for 45 s).

### How detections from several sensors become one object

**Left open.** The brief says an alarm is raised when "an object" enters a zone, but the feed only has per-sensor tracks, 906 of them. Nothing says which tracks are the same thing, or where the object is when sensors disagree.

**Chosen.** A new sensor track joins the nearest live object of the same class that has no track from that sensor yet, if it is within 150 m (drone, bird) or 50 m (person, vehicle, unknown). Otherwise it starts a new object. The track stays with that object until it ends, which is after 10 s without a detection. The object lives while any of its tracks does, and one sensor is enough. Its position combines the tracks updated in the last 3 s, each weighted by the sensor's own stated accuracy: a tower's range sigma along its line of sight and its bearing sigma across it, an RF detector's `pos_sigma_m` in every direction.

**Why.** Two sensors place the same drone a median 26 m apart and up to 142 m, while two different drones never come within 660 m, so a 150 m gate sits safely between. People are the opposite: 8 m apart for one person, but two people pass within 2.5 m, so distance alone cannot separate them. Deciding once, when the track starts, and allowing one track per sensor does. On the recording 906 tracks become 470 objects, and all 7 drones and all 76 people are one object each. The weighting matters because a tower knows direction to about 1 m and distance only to 20–40 m. With it, each of the 8 real intrusions is one unbroken stay in its zone. A plain mean breaks them into 14–19. The 10 s sits between the worst delivery delay (8.4 s) and the one reused track ID: `W-0101` is a person until 589 s and returns 51 s later as a vehicle 1.3 km away. By then the old track has ended, so the vehicle is a new object and inherits nothing from the person's alarm.

**Rejected.** Re-grouping every second by distance alone: 9 people merged with someone else for 200 s in total, and 3–7 drones split depending on the gate. A full tracker with a motion model: not measured, and more code than the alarm classes need. Known weak spot: vehicles following each other on the road sometimes share an object or split (8 of 70). No zone alarms on vehicles.

### Which clock drives the picture

**Left open.** "Live" and "the last 15 minutes" need a "now". The feed carries timestamps from six sensor clocks that do not agree, and the brief names no reference clock.

**Chosen.** "Now" is the latest timestamp received from a sensor with a trusted clock. `rf-2` is named untrusted in a setting: its detections are used and its timestamps are left as sent, but it never moves the clock. Zones and alarms are checked once per second of this clock, inside the pipeline. The server's own 1 Hz ticker only writes alarm changes to the database and publishes.

**Why.** On a real site "now" would be the server's clock, synced to the same source as the sensors. A recording cannot use it: its timestamps are in another month, and at `--speed 10` it runs ten times faster than the server. This clock stands in for it. Read once a second, it advanced by about 1 s on 1,197 of 1,197 reads and ran 0.4 s behind arrival, through the `rf-2` reboot, the 45 s `tower-e` silence and the `tower-s` backlog. `rf-2` is excluded because `sensors.json` marks its clock "not verified" and the data agrees: it is 2 s ahead of the others by arrival and about 3 s by position. Checking in feed time gives the same alarms at any replay speed and in tests.

**Rejected.** Any sensor moving the clock: `rf-2` led it 92 % of the time, so it stood still on 354 of 1,197 reads and jumped 2 s on 352, and every other sensor's data looked 1.3–2.2 s old on arrival. A server clock started from the first message: it needs the replay speed as a setting, and when the feed stops it keeps running, so tracks expire and the map empties while the system is in fact blind. Correcting `rf-2`'s timestamps by a fixed offset: the live picture uses each track's latest position, so the result is the same with a 0, 2 or 3 s correction.

### How times are shown across the DST change

**Left open.** The brief does not say how to show time. The site is in `Europe/Berlin`, and the recording crosses the autumn clock change: it starts at 02:50:00 on 25 October 2026, and 600 s in, the local clock goes from 02:59:59 back to 02:00:00.

**Chosen.** Every time is stored and sent as UTC (epoch milliseconds) and converted in the browser to site local time with its UTC offset: `02:59:15 GMT+2`, `02:00:48 GMT+1`. The label is the browser's own offset format (`shortOffset`), the same in every language. The zone comes from `sensors.json`, never from the browser. Sorting, durations and the slider position use the epoch value, and only the labels are local. In the alarm list the acknowledgement time is the picture clock at the ack. The wall-clock `acked_at` stays in the record for audit.

**Why.** Five alarms open before the change and three after. In plain local time the list, oldest first, reads 02:58:58, 02:59:15, 02:01:16, and the fuel-store alarm opens at 02:59:15 and closes at 02:00:48, 93 s later. The offset on each time explains both. From 600 s to the end of the recording every timeline window spans the change, so the slider labels carry it too. I kept local time because the operator talks to people on site in local time. The zone is the site's because the screen may be opened from a browser set to another zone. The ack is shown on the picture clock because in a replay the wall clock is weeks away from the recording.

**Rejected.** *Local time with no label.* The two cases above read as errors. *Zone names (CEST, CET).* The browser picks them by language: a German one shows MESZ and MEZ, a US one GMT+2 and GMT+1. *UTC only.* Always in order, but a guard on site would have to convert every time. *Local and UTC side by side.* Two times on every row for a case that comes up one hour a year.

### What "the picture at T" means on the timeline

**Left open.** The brief asks for "what the picture was at any moment in the last 15 minutes". It does not say whether that means what the system knew at that moment or what it knows now about that moment, and data can arrive late.

**Chosen.** The picture at T is what the system knew at T. One picture is saved per second of picture clock (objects with their fused positions, sensor states) and never rewritten. The last 900 are kept, and T shows the save at or before T. On the map an object is marked as in alarm at T when an alarm on it covers T: opened at or before T and not closed before T. The alarm list stays live while the operator looks back. An alarm on the map at T shows as acknowledged when it was acknowledged at or before T, using the picture clock stored with each acknowledgement.

**Why.** Late data is rare here: 110 of 58,620 detections arrive more than 1 s late, all from `tower-s` in the seconds 899–907, and outside them the worst delay is 0.7 s. Rebuilding would change 9 seconds of 1,200. The saved pictures are the ones the alarms were decided on, so the map at T agrees with the alarm list. An alarm's "since" time is the first of its three checks inside, so moving the slider to that time shows the object entering the zone. A picture holds 34 objects on average and 43 at most, so 900 of them fit in memory. The save follows the picture clock because a wall-clock save at `--speed 10` would keep one picture per 10 s.

**Rejected.** *Rebuilding the picture from every detection stamped up to T.* It needs the raw detections kept, and correlation and fusion run again on each request. It trusts every sensor's timestamp, and `rf-2`'s are 3 s ahead, which puts a drone 54 m off. *Showing alarms as they were on screen at T*, from 2 s after the opened time until 5 s after the object left. An audit would want this, and it needs the raise time stored. *The alarm list as of T.* A new alarm would be hidden while the operator looks at the past.

### What the operator sees when a sensor goes silent

**Left open.** The brief says nothing about sensor health. The feed has a heartbeat every 2 s per sensor and three silences: `rf-2` for 6 s at 449 s (it then reports `booting`), `tower-s` for 8 s at 900 s, and `tower-e` for 45 s at 1110 s.

**Chosen.** A sensor is silent when no message of any kind has arrived from it for 5 s of picture clock. Otherwise it has the state of its last heartbeat, `ok` or `booting`. While a sensor is silent or booting, the UI shows a banner with its name and since when, and its marker on the map changes. Sensor states are saved with each second of the picture, so the timeline shows them: in review the markers show the states at T. The banner stays on the live state, like the alarm list, so looking back never hides a new fault. Objects and alarms follow the rules above: an object other sensors still see carries on, an object only the silent sensor saw holds its last position for 10 s and then ends, and an open alarm on it closes as "lost". A sensor fault needs no acknowledgement.

**Why.** In normal running the longest gap between two messages from one sensor is 2.3 s, so 5 s raises no false flag in this recording and catches all three silences. For `tower-e` the flag comes up at 1115 s, 5 s before the 9 objects only it could see (6 people, 2 vehicles, 1 bird) leave the map. The 6 people were 455–718 m from the fuel store and return at 1156 s as new objects. For 36 s the map shows empty ground where people are walking, and the banner is what tells the operator. No zone goes unwatched: by the ranges in `sensors.json`, each zone stays in range of at least two sensors for every class it alarms on, with any one sensor out. I measure silence by arrival on the picture clock, so `rf-2`'s wrong timestamps and the replay speed do not affect it. If every trusted sensor stops, the clock stops too, and that is the stale-feed banner.

**Rejected.** *10 s, the track timeout.* The flag would appear at the moment the objects vanish, and the two short silences would go unreported. *Freezing the objects until the sensor returns.* `tower-e` comes back with 12 new track ids and none of the 12 old ones, so each person would be on the map twice. *Shading the ground no reporting sensor covers.* Right for a real site; here it would shade 0.74 km² of open ground and no zone. *A sensor fault as an alarm to acknowledge.* It adds 3 alarms to the 8 real ones. On a real site I would raise one after a longer silence: at 30 s only `tower-e` would.

### Acknowledging an alarm that is already closed

**Left open.** The brief says an acknowledgement records who and when and does not make the object go away. It does not say what happens when the object has gone before anyone acknowledged.

**Chosen.** A closed alarm is acknowledged the same way as an open one, and the record is the same: who and when. Closing never acknowledges, and acknowledging never closes. A closed alarm stays in the list, marked with how it closed and when, until it is acknowledged. Once an alarm is both closed and acknowledged it moves below the others and leaves the list 15 minutes after it closed. The order is unacknowledged first, then oldest first, whether open or closed.

**Why.** Five of the 8 alarms are open on screen for under 30 s (20–27 s, all drones), so an operator who takes half a minute acknowledges a closed alarm more often than an open one. A drone that crossed the core for 19 s is something the operator has to see, and the acknowledgement is the record that they did. I do not rank open above closed because the person lost inside `restricted-core` at 590 s is a closed alarm and the most serious of the 8. The 15 minutes match the timeline: while the row is in the list the operator can still look at what happened, and all 8 alarms fit in that window at once. The record itself stays in SQLite.

**Rejected.** *Acknowledging automatically on close.* The five short crossings would clear themselves with nobody having looked. *Refusing the acknowledgement once closed.* The alarm could never leave the list. *Removing the row the moment it is closed and acknowledged.* It is the usual rule for industrial alarm lists, which have a journal to go back to; here the row would vanish in the same click. *Keeping every alarm in the list.* At this recording's rate that is 24 rows an hour.

### Open alarms after a restart

**Left open.** The brief does not mention restarts. Alarms and acknowledgements are in SQLite and survive one. Objects are in memory and do not, so an alarm open at the restart points at an object that no longer exists. A feed reconnect does the same, because the picture starts fresh.

**Chosen.** When the picture starts fresh, every open alarm is closed with a third reason, "interrupted", at its last seen time. Acknowledgements are kept, and an interrupted alarm not yet acknowledged stays in the list like any closed alarm. Nothing is re-attached: an intruder still in the zone passes the opening rule again and gets a new alarm with its own acknowledgement. Object ids never repeat across restarts, so a new object cannot be linked to an old alarm. A feed reconnect keeps the saved pictures, and a T inside the gap shows the last picture before it, with that picture's own time. A process restart empties them, because they are in memory.

**Why.** An alarm left open would claim something is in the zone now, at a position that no longer updates. Closing it as "lost" would say the sensors lost the intruder, when it was the system that stopped watching. I cut the recording at two points inside each of the 8 intrusions and started from there: in all 16 runs the alarm is raised again 2–3 s after data returns. The cost is one more acknowledgement per intrusion open at the restart. The saved pictures stay after a reconnect because a gap in the feed does not make the earlier ones wrong. An alarm is open for 274 of the recording's 1,200 s, so a restart at a random moment hits one 23 % of the time.

**Rejected.** *Leaving the alarms open*, for the reason above. *Re-attaching the old alarm to the first object of the same class that enters the zone.* It saves one acknowledgement. It can also hand an acknowledged alarm to a different intruder, and the recording has no case to test the match on. *Rebuilding the objects from saved pictures.* The history is in memory too, and after real downtime the positions would be stale.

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
- **Tower bearing accuracy.** The position weighting trusts the stated ±0.15°. The stated range error matches the recording (24.8 m measured against 27.7 m stated for `tower-e`). Bearing could not be checked, because the recording has no target known to be still. If bearings are worse on site, the fused position is too confident sideways.
- **Sensors disagreeing on class.** In the recording they never do. Correlation requires the same class, so a drone that one tower calls a bird would become two objects, and only one would alarm.
- **A real server clock.** On site "now" should be the server clock synced to the site's PTP source, with each sensor's offset measured against it and bad ones flagged. Here the untrusted sensor is named by hand. A tower clock drifting by less than the 60 s guard would go unnoticed, and if every trusted sensor went silent the clock would stop.
- **`rf-2` on the timeline.** Its timestamps stay about 3 s ahead. The live picture and the saved pictures use each track's latest position, so both are unaffected. A timeline rebuilt from raw positions by timestamp would draw `rf-2`'s view of a drone about 54 m behind the others (3 s at 18 m/s).
- **Two intruders in one zone, one object in two zones.** The recording has neither, so it cannot tell the three alarm definitions apart: all give 8 alarms. The chosen one handles both by design, which only tests with constructed inputs can check.
- **The hole in `restricted-core`.** A drone can hover in it with no alarm (see "When an alarm opens"). Before going live I would ask the site whether the hole is meant to be open to drones.
- **Reduced coverage is simulated.** The 3 s wait was tested by removing sensors from the recording's own cases. Real partial coverage (weather, a blocked view) may behave differently.
- **Re-entry, and an intruder lost then found.** In the recording no object returns to a zone after its alarm closed, and no lost intruder is seen again. Both rules need tests with constructed inputs. A person found again more than 10 s after being lost is a new object and a new alarm, and nothing links the two. An object that leaves a zone and ends within the 5 s closes as "left" by rule. The recording has no such case: the seven objects that leave stay on the map for 29–100 s afterwards.
- **Track timeout against delivery delay.** An object ends 10 s after its last detection, and that now closes alarms as "lost". The worst delivery delay in the recording is 8.4 s (`tower-s`). A longer backlog on site would close alarms for objects a sensor is still tracking.
- **An intruder the cameras cannot classify.** `unknown` objects raise no alarm. In the recording none of them behaves like an intruder and no track ever changes class, so I could not test a person first reported as `unknown`. On a real site I would keep these objects on record, review them, and measure how often an intruder starts as `unknown` before trusting this rule. The next step would be to escalate on behaviour: an `unknown` that stays inside a zone longer than a limit becomes an alarm. Every `unknown` in the recording is gone within 39 s, so a 60 s limit would raise nothing here. I have not built or tested it.
- **A sensor going silent during an intrusion.** None of the three silences overlaps an intrusion, so an alarm closing as "lost" because its only sensor stopped is untested on real data. The 5 s limit comes from one recording with a 2 s heartbeat. The coverage claim uses the nominal ranges in `sensors.json`. The recording agrees with them for people (farthest detection 1,022–1,031 m against 1,000 m), but I did not check terrain or line of sight.
- **Late data during an intrusion.** The only late data (`tower-s`, 899–907 s) falls outside every intrusion. The timeline shows what the system knew at each second, so a backlog during an intrusion would leave the saved pictures up to 8 s behind for that sensor. I have not tested what the timeline and the alarm show then.
- **How long alarms wait for an acknowledgement.** I have no operator data. A closed alarm stays in the list until acknowledged, so on an unattended screen the list grows by 24 an hour at this recording's rate. A real site needs a rule for that (a shift handover, or escalation to a second person), and I have not designed one.
- **A restart during an intrusion.** Simulated by cutting the recording, not by restarting the running system. I did not measure how long the backend takes to come back. An intruder who leaves during the downtime leaves an "interrupted" alarm and no record of leaving. The recording has no feed gap, so the timeline across one is untested.
- **The spring clock change, and the browser's zone data.** The recording has only the autumn change. In spring an hour is skipped (01:59:59 to 03:00:00); the same display should handle it, untested. Local times are formatted by the browser, so an old browser on an offline site could apply out-of-date zone rules. Not checked.
- **A feed that starts over.** If the replay server restarts, the same 20 minutes play again and the picture clock goes back 20 minutes. Alarms from the first run then carry times ahead of the clock, and a closed, acknowledged one stays in the list longer than 15 minutes. Saved pictures from the first run sit ahead of the clock too. I did not handle this, because a real feed does not go back in time. `docker compose down -v` clears the first run (see the README).
- **Load beyond this site.** Tested at ~50 msg/s and with `--speed 10`. More sensors or a busier site is untested.

Site and infrastructure:

- **Server clock on an offline site.** `acked_at` is the server's wall clock and is the audit record. Without internet NTP the server has to sync to a site time source (the towers already have a PTP grandmaster). Not checked.
- **Operator identity.** The operator name is typed into the UI and trusted by the backend. A real site needs authentication that works offline (local accounts or an on-site identity provider), with the operator taken from the session.
