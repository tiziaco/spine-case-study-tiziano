"""LiveState: the in-memory picture, and the one place the pipeline stages are wired together.

Only the ingest task changes it, through synchronous methods: a method never yields to the event loop, so
readers (the ticker, HTTP handlers) never see a half-applied message, and no locks are needed.

"Now" is the picture clock, `now_ms`: the latest time from a sensor whose clock is trusted. A sensor in
`untrusted_clock_sensors` (rf-2, whose clock runs ~2 s ahead, data-notes #8) is processed like
any other, but its timestamps never move the clock. Never the wall clock, so a sped-up replay and the tests
behave the same as a live feed. The clock starts once `clock_quorum` trusted sensors agree within MAX_AHEAD_MS, at
process start and again after each feed reconnect, so one broken sensor clock cannot start it far ahead. Until then
there is no picture, and detections are skipped.

The picture is built once per second of that clock, by one step, when the clock enters a new whole second. A
step sees what arrived before the line that moved the clock into its second, and is stamped with the whole
second. Between steps, `picture` is the last one built: what the map shows and what later checks will run on.

Each step also runs the alarm rules. Their changes wait in a pending store, the latest one per alarm, until the
ticker (runtime/ticker.py) has committed them and drops them.

Each step also checks the sensors (pipeline/health.py), before the picture is built, so every picture, live and
saved, carries each sensor's state. Any parsed line counts as a message from its sensor, stamped with the clock after
the line is processed. A clock start (process start, feed reconnect) makes every sensor `ok` and heard: a change for
each sensor that was not, so the log follows what the pictures show.

Each step ends by saving its picture. The last `pictures_kept` are kept, one per second, and a save is never
rewritten: the picture at T is what the system knew at T. A feed reconnect keeps them, unless the feed started over
(a clock more than the track timeout behind the newest save: a restarted replay server); a new LiveState (a process
restart) starts with none.
"""

from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass

from app.pipeline.alarms import AlarmChange, AlarmRules
from app.pipeline.clean import Cleaner, Counters, EpochMs, LatLon
from app.pipeline.correlate import Correlator, LiveObject
from app.pipeline.health import SensorHealth, SensorMonitor
from app.pipeline.parse import parse_line
from app.pipeline.tracks import TrackStore
from app.pipeline.zones import Zone

# A ts further ahead of the picture clock than this is a broken sensor clock, not a gap in the feed: a feed
# silent for longer than the 10 s read timeout (runtime/ingest.py) reconnects, and that resets the clock. Normal
# skew is ~2 s (rf-2, #2). Dropped and counted, so one bad ts can never carry the clock further than this. A ts
# ahead by less still moves it, and the picture stands still until the other sensors catch up (DECISIONS.md, "What I
# did not verify"). The same distance is how close the sensors' times must be to start the clock.
MAX_AHEAD_MS = 60_000


@dataclass(frozen=True, slots=True)
class Picture:
    at_ms: EpochMs | None  # the whole second of the picture clock it was built on; None before the first step
    objects: tuple[LiveObject, ...]  # in creation order
    sensors: tuple[SensorHealth, ...] = ()  # one per sensor in sensors.json, in its order; empty before the first step


class LiveState:
    def __init__(
        self,
        site_centre: LatLon,
        track_timeout_ms: EpochMs,
        *,
        gate_airborne_m: float,
        gate_ground_m: float,
        fusion_fresh_ms: EpochMs,
        untrusted_clock_sensors: frozenset[str],
        id_token: str,
        zones: Sequence[Zone],
        alarm_open_checks: int,
        alarm_close_checks: int,
        pictures_kept: int,
        clock_quorum: int,
        sensors: Sequence[str],
        sensor_silent_ms: EpochMs,
    ) -> None:
        self.counters = Counters()  # cumulative: survive stream reconnects
        self.connected = False  # the sensor feed, as last reported by the ingest task
        self.connections = 0
        self.now_ms: EpochMs | None = None  # picture clock; None until trusted sensors agree (_start_clock)
        self._untrusted_clock_sensors = untrusted_clock_sensors
        self._clock_quorum = clock_quorum
        self._start_ts: dict[str, EpochMs] = {}  # before the clock starts: each trusted sensor's latest time
        self._track_timeout_ms = track_timeout_ms
        self._cleaner = Cleaner(site_centre, self.counters)
        self._tracks = TrackStore(track_timeout_ms, self.counters)
        self._correlator = Correlator(
            site_centre,
            gate_airborne_m=gate_airborne_m,
            gate_ground_m=gate_ground_m,
            fresh_ms=fusion_fresh_ms,
            id_token=id_token,
        )
        self._alarms = AlarmRules(
            zones, open_checks=alarm_open_checks, close_checks=alarm_close_checks, id_token=id_token
        )
        # The latest change per alarm id, until the ticker has committed it. A change is the alarm's whole state,
        # so a newer one replaces an older one: one write per changed alarm per tick, at any replay speed.
        self._pending: dict[str, AlarmChange] = {}
        self._sensors = SensorMonitor(sensors, sensor_silent_ms, self.counters)
        self._sensor_changes: list[SensorHealth] = []  # until the ingest task takes them to log
        self.picture = Picture(None, ())  # replaced whole by each step, never changed in place
        self._reset_pending = False
        self._saved: deque[Picture] = deque(maxlen=pictures_kept)  # in time order, by construction

    def saved_at(self, at_ms: EpochMs) -> Picture | None:
        """The saved picture at or before `at_ms`: what the system knew then. None when there is none."""
        for picture in reversed(self._saved):  # newest first: at most `pictures_kept`
            if picture.at_ms is not None and picture.at_ms <= at_ms:
                return picture
        return None

    @property
    def oldest_at_ms(self) -> EpochMs | None:
        """The oldest saved picture's time: the left end of the timeline. None when none is saved."""
        return self._saved[0].at_ms if self._saved else None

    def pending_alarm_changes(self) -> list[AlarmChange]:
        """A copy, in the order the alarms were first queued."""
        return list(self._pending.values())

    def drop_alarm_change(self, change: AlarmChange, *, rejected: bool = False) -> None:
        """The ticker's one mutation, after its commit: remove the change, unless a newer one replaced it while
        the ticker awaited (that one still has to be written). `rejected`: the database refused it for good."""
        if self._pending.get(change.alarm_id) is change:
            del self._pending[change.alarm_id]
        if rejected:
            self.counters.alarm_changes_rejected += 1

    # Mutations: the ingest task only.

    def take_sensor_changes(self) -> list[SensorHealth]:
        """The sensor state changes since the last call, in order, for the ingest task to log."""
        changes, self._sensor_changes = self._sensor_changes, []
        return changes

    def ingest(self, line: str) -> None:
        """Process one feed line. Never raises on bad data: counts, repairs or skips."""
        if not line.strip():
            return
        if self._reset_pending:
            self._reset()
        self.counters.lines += 1
        raw = parse_line(line)
        if raw is None:
            self.counters.unparseable += 1
            return
        self._process(raw)
        # Last: any parsed line shows its sensor is sending, kept or not. Stamped with the clock this line may have
        # moved. A step this line ran saw the sensor's arrival as before the line; a heartbeat's state is taken first.
        self._sensors.heard(raw.get("sensor"), self.now_ms)

    def _process(self, raw: dict) -> None:
        if raw["type"] == "status":
            status = self._cleaner.status(raw)
            if status is None:
                return
            self._sensors.reported(status.sensor, status.state)  # by arrival: a wrong ts does not matter for it
            if not self._too_far_ahead(status.ts):
                self._advance(status.sensor, status.ts)  # heartbeats keep the clock moving: silent tracks expire
            return

        detection = self._cleaner.detection(raw)
        if detection is None or self._too_far_ahead(detection.ts):
            return
        now_ms = self._advance(detection.sensor, detection.ts)
        if now_ms is None:  # an untrusted sensor before the clock started: skipped before dedup, so a later copy
            self.counters.no_clock += 1  # of the same message is still used
            return
        if not self._cleaner.is_first_valid_copy(detection, now_ms):
            return
        if not self._cleaner.is_latest_revision(detection, now_ms):
            return
        track = self._tracks.update(detection, now_ms)
        if track is not None:  # a new track joins its object now, at its first detection, and stays with it
            self._correlator.assign(track, self._tracks.tracks(), now_ms)

    def stream_connected(self) -> None:
        """A new connection starts a fresh picture, from its first line. What was sent while away is gone (the
        feed is live), the tracks it would have updated are stale, and the source may have restarted on another
        clock: a restarted replay server starts its recording over, and every message would look late or
        duplicate (the saved pictures of the earlier run go when the clock starts: _start_clock). Until a line
        arrives the last picture stays: the replay server accepts connections after the recording ends and closes
        them without data, and each retry must not wipe the map."""
        self.connected = True
        self.connections += 1
        self._reset_pending = True

    def stream_disconnected(self) -> None:
        self.connected = False

    def _reset(self) -> None:
        self._queue(self._alarms.interrupt())  # first: closes the open alarms at their last seen time
        self._reset_pending = False
        self.now_ms = None
        self._start_ts.clear()
        self.picture = Picture(None, ())
        self._cleaner.clear()
        self._tracks.clear()
        self._correlator.clear()  # object ids go on counting: they never repeat
        self._sensors.clear()  # the untaken sensor changes stay: they are log lines for things that happened

    def _too_far_ahead(self, ts: EpochMs) -> bool:
        # Before the clock starts there is nothing to compare with: _start_clock checks those times against each other.
        if self.now_ms is not None and ts - self.now_ms > MAX_AHEAD_MS:
            self.counters.future_ts += 1
            return True
        return False

    def _advance(self, sensor: str, ts: EpochMs) -> EpochMs | None:
        """Move the clock on a trusted sensor's time, and step if it entered a new second. Returns the clock: None
        until it has started."""
        if sensor not in self._untrusted_clock_sensors:
            if self.now_ms is None:
                self._start_clock(sensor, ts)
            elif ts > self.now_ms:
                self.now_ms = ts
        if self.now_ms is None:
            return None
        at_ms = self.now_ms - self.now_ms % 1000
        if at_ms != self.picture.at_ms:  # a jump of several seconds runs one step, at the latest
            self._step(at_ms)
        return self.now_ms

    def _start_clock(self, sensor: str, ts: EpochMs) -> None:
        """Start the clock once `clock_quorum` trusted sensors' latest times lie within MAX_AHEAD_MS, at the latest of
        them. A sensor whose clock is far off agrees with no one and is left out; once the clock runs, its lines are
        too far ahead (dropped) or behind (they never move it)."""
        self._start_ts[sensor] = max(ts, self._start_ts.get(sensor, ts))
        times = sorted(self._start_ts.values())
        for i in range(len(times) - self._clock_quorum, -1, -1):  # the latest agreeing group first
            if times[i + self._clock_quorum - 1] - times[i] <= MAX_AHEAD_MS:
                self.now_ms = times[i + self._clock_quorum - 1]
                self._sensor_changes += self._sensors.start(self.now_ms)
                self._start_ts.clear()
                self._drop_saves_of_an_earlier_run(self.now_ms)
                return

    def _drop_saves_of_an_earlier_run(self, now_ms: EpochMs) -> None:
        """The clock started far behind the newest save: the feed started over (a restarted replay server plays its
        recording again). Those saves are another run's, and ahead of the clock, so no step would save until the
        clock passed them. A reconnect's first lines can be late, by less than the track timeout: those saves stay."""
        newest = self._saved[-1].at_ms if self._saved else None
        if newest is not None and newest - now_ms > self._track_timeout_ms:
            self._saved.clear()

    def _step(self, at_ms: EpochMs) -> None:
        self._tracks.expire(at_ms)
        self._sensor_changes += self._sensors.check(at_ms)
        objects = self._correlator.objects(self._tracks.tracks(), at_ms)
        self.picture = Picture(at_ms, objects, self._sensors.states())
        self._queue(self._alarms.step(self.picture.objects, at_ms))
        # Last: save the picture, once per second of picture clock. A step for a second already saved (the first
        # line after a reconnect can land in one) saves nothing: the first save for a second is final.
        if not self._saved or at_ms > self._saved[-1].at_ms:
            self._saved.append(self.picture)

    def _queue(self, changes: list[AlarmChange]) -> None:
        for change in changes:
            self._pending[change.alarm_id] = change
