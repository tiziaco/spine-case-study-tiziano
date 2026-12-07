import { describe, expect, it } from "vitest"

import {
  type Ack,
  type Alarm,
  alarmedObjects,
  alarmSpans,
  assignLabels,
  queueGroups,
  REPLAY_LEAD_MS,
  replayStart,
  upsertAlarm,
  visibleAlarms,
} from "./alarms"

// Open and unacknowledged unless overridden.
function alarm(overrides: Partial<Alarm>): Alarm {
  return {
    id: "a",
    zone_id: "restricted-core",
    object_id: "o",
    object_class: "drone",
    opened_at_ms: 1000,
    last_seen_at_ms: 1000,
    closed_at_ms: null,
    close_reason: null,
    sensors: ["tower-n"],
    lat: 48.31,
    lon: 11.91,
    ack: null,
    ...overrides,
  }
}

const ack: Ack = { operator: "Tiziano", acked_at: "2026-10-25T00:53:02Z", acked_at_ms: 5000 }
const T0 = 1_792_889_400_000
const alarmOpenedAt = (opened_at_ms: number) => alarm({ opened_at_ms })

describe("upsertAlarm", () => {
  it("replaces an alarm it already has and appends a new one", () => {
    const a = alarm({ id: "a" })
    const closed = { ...a, closed_at_ms: 2000, close_reason: "left" as const }
    expect(upsertAlarm([a], closed)).toEqual([closed])
    expect(upsertAlarm([a], alarm({ id: "b" }))?.map((x) => x.id)).toEqual(["a", "b"])
  })
  it("keeps the ack when an older copy without it arrives late", () => {
    const acked = alarm({ id: "a", ack })
    const olderButClosed = alarm({ id: "a", closed_at_ms: 2000, close_reason: "left" })
    expect(upsertAlarm([acked], olderButClosed)).toEqual([{ ...olderButClosed, ack }])
  })
  it("leaves an unloaded list alone: the first fetch brings the alarm", () => {
    expect(upsertAlarm(undefined, alarm({ id: "a" }))).toBeUndefined()
  })
})

describe("visibleAlarms", () => {
  const AT = 2_000_000
  it("drops a closed, acknowledged alarm more than 15 minutes after it closed", () => {
    const shown = visibleAlarms(
      [
        alarm({ id: "edge", closed_at_ms: AT - 900_000, ack }),
        alarm({ id: "gone", closed_at_ms: AT - 900_001, ack }),
        alarm({ id: "old-unacked", closed_at_ms: 1 }),
        alarm({ id: "open-acked", ack }),
      ],
      AT,
    )
    expect(shown.map((a) => a.id)).toEqual(["edge", "old-unacked", "open-acked"])
  })
  it("keeps what the server sent while there is no picture clock", () => {
    expect(visibleAlarms([alarm({ id: "old", closed_at_ms: 1, ack })], null)).toHaveLength(1)
  })
})

describe("alarmedObjects", () => {
  it("marks objects with an open alarm, and unacknowledged wins", () => {
    const looks = alarmedObjects([
      alarm({ id: "1", object_id: "x" }),
      alarm({ id: "2", object_id: "x", ack }),
      alarm({ id: "3", object_id: "y", ack }),
      alarm({ id: "4", object_id: "z", closed_at_ms: 2000 }),
    ], null)
    expect([...looks].map(([id, mark]) => [id, mark.look])).toEqual([["x", "unacknowledged"], ["y", "acknowledged"]])
  })

  it("marks an object with the alarm that needs acting on", () => {
    const acked = alarm({ id: "1", object_id: "x", opened_at_ms: 500, ack })
    const unacked = alarm({ id: "2", object_id: "x", opened_at_ms: 900 })
    for (const list of [[acked, unacked], [unacked, acked]]) {
      const mark = alarmedObjects(list, null).get("x")
      expect(mark?.alarm).toBe(unacked)
      expect(mark?.look).toBe("unacknowledged")
    }
  })

  it("takes the oldest opened when several alarms are alike", () => {
    const older = alarm({ id: "1", object_id: "x", opened_at_ms: 500 })
    const newer = alarm({ id: "2", object_id: "x", opened_at_ms: 900 })
    expect(alarmedObjects([newer, older], null).get("x")?.alarm).toBe(older)
  })

  it("keeps marking an object that left its zone until the alarm is acknowledged", () => {
    const left = { closed_at_ms: 2000, close_reason: "left" as const }
    const looks = alarmedObjects([
      alarm({ id: "1", object_id: "x", ...left }),
      alarm({ id: "2", object_id: "y", ...left, ack }),
      alarm({ id: "3", object_id: "z", closed_at_ms: 2000, close_reason: "lost" }),
      alarm({ id: "4", object_id: "w", closed_at_ms: 2000, close_reason: "interrupted" }),
    ], null)
    expect([...looks].map(([id, mark]) => [id, mark.look])).toEqual([["x", "left"]])
  })

  it("puts an alarm inside its zone before one that left, and one that left before an acknowledged one", () => {
    const left = { closed_at_ms: 800, close_reason: "left" as const }
    const inside = alarm({ id: "1", object_id: "x", opened_at_ms: 900 })
    const xLeft = alarm({ id: "2", object_id: "x", opened_at_ms: 500, ...left })
    const yAcked = alarm({ id: "3", object_id: "y", opened_at_ms: 500, ack })
    const yLeft = alarm({ id: "4", object_id: "y", opened_at_ms: 600, ...left })
    const marks = alarmedObjects([xLeft, inside, yAcked, yLeft], null)
    expect(marks.get("x")).toEqual({ alarm: inside, look: "unacknowledged" })
    expect(marks.get("y")).toEqual({ alarm: yLeft, look: "left" })
  })
})

describe("alarmedObjects at T", () => {
  const s = (seconds: number) => T0 + seconds * 1000
  // The recording's first alarm: opened 131 s in (raised at 133 s), closed 153 s in.
  const first = alarm({ object_id: "drone", opened_at_ms: s(131), closed_at_ms: s(153), close_reason: "left" })

  it.each([
    [130, undefined],
    [131, "unacknowledged"], // from its opened time, 2 s before it was raised
    [152, "unacknowledged"],
    [153, "left"], // the closed time is the first second outside the zone
    [900, "left"], // never acknowledged
  ])("at %i s the drone is marked: %s", (second, look) => {
    expect(alarmedObjects([first], s(second)).get("drone")?.look).toBe(look)
  })
  it("is acknowledged from the ack's picture time on, unacknowledged before, and unmarked once it left", () => {
    const acked = { ...first, ack: { ...ack, acked_at_ms: s(140) } }
    const looks = [139, 140, 152, 153].map((second) => alarmedObjects([acked], s(second)).get("drone")?.look)
    expect(looks).toEqual(["unacknowledged", "acknowledged", "acknowledged", undefined])
  })
  it("marks an object that left only until the ack's picture time", () => {
    const ackedLater = { ...first, ack: { ...ack, acked_at_ms: s(170) } }
    const looks = [160, 170].map((second) => alarmedObjects([ackedLater], s(second)).get("drone")?.look)
    expect(looks).toEqual(["left", undefined])
  })
  it("does not mark an object whose alarm closed as lost", () => {
    expect(alarmedObjects([{ ...first, close_reason: "lost" }], s(153)).has("drone")).toBe(false)
  })
  it("marks an alarm that is still open, from its opened time", () => {
    const open = alarm({ object_id: "drone", opened_at_ms: s(131) })
    expect([130, 131, 900].map((second) => alarmedObjects([open], s(second)).has("drone"))).toEqual([false, true, true])
  })
  it("lets unacknowledged win at T", () => {
    const acked = { ...first, id: "1", ack: { ...ack, acked_at_ms: s(140) } }
    expect(alarmedObjects([acked, { ...first, id: "2" }], s(150)).get("drone")?.look).toBe("unacknowledged")
  })
})

describe("assignLabels", () => {
  const opened = (id: string, opened_at_ms: number) => alarm({ id, opened_at_ms })

  it("numbers alarms in the order they opened, the first time it sees them", () => {
    const labels = assignLabels(new Map(), [opened("b", 20), opened("a", 10)])
    expect([...labels]).toEqual([["a", 1], ["b", 2]])
  })

  it("keeps numbers across a refetch and gives new alarms the next ones", () => {
    const first = assignLabels(new Map(), [opened("a", 10), opened("b", 20)])
    expect(assignLabels(first, [opened("b", 20), opened("a", 10)])).toBe(first) // same map: no re-render
    const next = assignLabels(first, [opened("b", 20), opened("c", 30)]) // "a" left the list
    expect([...next]).toEqual([["a", 1], ["b", 2], ["c", 3]])
    expect([...first]).toEqual([["a", 1], ["b", 2]]) // the old map is not changed
  })

  it("breaks a tie in opened time by id", () => {
    expect([...assignLabels(new Map(), [opened("y", 10), opened("x", 10)])]).toEqual([["x", 1], ["y", 2]])
  })

  it("gives an alarm that opened before a numbered one the next number, not a used one", () => {
    const first = assignLabels(new Map(), [opened("b", 20)])
    expect([...assignLabels(first, [opened("a", 10), opened("b", 20)])]).toEqual([["b", 1], ["a", 2]])
  })
})

describe("queueGroups", () => {
  const at = 100_000
  const u1 = alarm({ id: "u1", opened_at_ms: 10, closed_at_ms: 30, close_reason: "left" })
  const u2 = alarm({ id: "u2", opened_at_ms: 20 })
  const h = alarm({ id: "h", opened_at_ms: 5, ack })
  const c1 = alarm({ id: "c1", opened_at_ms: 1, closed_at_ms: 40_000, close_reason: "lost", ack })
  const c2 = alarm({ id: "c2", opened_at_ms: 2, closed_at_ms: 50_000, close_reason: "left", ack })
  const list = [c1, h, u2, c2, u1]

  it("groups the queue: oldest unacknowledged next, then waiting, in hand, closed newest first", () => {
    expect(queueGroups(list, at)).toEqual({ next: u1, waiting: [u2], inHand: [h], closed: [c2, c1] })
  })

  it("has no next alarm when every alarm is acknowledged", () => {
    expect(queueGroups([h, c1], at)).toEqual({ next: null, waiting: [], inHand: [h], closed: [c1] })
  })

  it("leaves out closed, acknowledged alarms after 15 minutes of picture clock", () => {
    expect(queueGroups(list, 50_000 + 15 * 60_000 + 1).closed).toEqual([])
  })
})

describe("alarmSpans", () => {
  const range = { fromMs: 0, toMs: 100_000 }
  const span = (id: string, opened_at_ms: number, closed_at_ms: number | null) =>
    alarm({ id, opened_at_ms, closed_at_ms, close_reason: closed_at_ms === null ? null : "left" })
  const numbered = (...ids: string[]) => new Map(ids.map((id, i) => [id, i + 1]))

  it("clips spans to the range and runs open ones to its end", () => {
    const spans = alarmSpans([span("a", -5_000, 10_000), span("b", 90_000, null)], range, numbered("a", "b"))
    expect(spans).toEqual([
      { alarmId: "a", label: 1, startMs: 0, endMs: 10_000, open: false, lane: 0 },
      { alarmId: "b", label: 2, startMs: 90_000, endMs: 100_000, open: true, lane: 0 },
    ])
  })

  it("leaves out alarms that ended before the range or have no number", () => {
    const spans = alarmSpans([span("a", -20_000, -1_000), span("b", -20_000, 0), span("c", 10_000, null)], range, numbered("a", "b"))
    expect(spans).toEqual([])
  })

  it("reuses a lane once its last span has ended", () => {
    const spans = alarmSpans([span("a", 0, 10_000), span("b", 20_000, 30_000)], range, numbered("a", "b"))
    expect(spans.map((s) => s.lane)).toEqual([0, 0])
  })

  it("puts overlapping spans in the next free lane", () => {
    const spans = alarmSpans([span("b", 10_000, 60_000), span("a", 0, 50_000)], range, numbered("a", "b"))
    expect(spans.map((s) => [s.alarmId, s.lane])).toEqual([["a", 0], ["b", 1]])
  })

  it("puts a span with no free lane in the third", () => {
    const four = ["a", "b", "c", "d"].map((id) => span(id, 10_000, 40_000))
    expect(alarmSpans(four, range, numbered("a", "b", "c", "d")).map((s) => s.lane)).toEqual([0, 1, 2, 2])
  })
})

describe("replayStart", () => {
  const range = { fromMs: T0, toMs: T0 + 900_000 }
  it("replays from 3 s before the alarm opened", () => {
    expect(REPLAY_LEAD_MS).toBe(3000)
    expect(replayStart(alarmOpenedAt(T0 + 60_000), range)).toBe(T0 + 57_000)
  })
  it("starts at the left end when the 3 s lead falls before it", () => {
    expect(replayStart(alarmOpenedAt(T0 + 1_000), range)).toBe(T0)
  })
  it("replays an alarm that opened exactly at the left end", () => {
    expect(replayStart(alarmOpenedAt(T0), range)).toBe(T0)
  })
  it("cannot replay an alarm that opened before the left end, or with no range", () => {
    expect(replayStart(alarmOpenedAt(T0 - 1_000), range)).toBeNull()
    expect(replayStart(alarmOpenedAt(T0 + 60_000), null)).toBeNull()
  })
})
