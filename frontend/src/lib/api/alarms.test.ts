import { describe, expect, it } from "vitest"

import { type Ack, type Alarm, alarmedObjects, sortAlarms, upsertAlarm, visibleAlarms } from "./alarms"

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

describe("sortAlarms", () => {
  it("puts unacknowledged first, then acknowledged and open, then closed and acknowledged, each oldest first", () => {
    const input = [
      alarm({ id: "closed-acked", opened_at_ms: 100, closed_at_ms: 200, ack }),
      alarm({ id: "open-acked", opened_at_ms: 500, ack }),
      alarm({ id: "open-late", opened_at_ms: 3000 }),
      alarm({ id: "open-early", opened_at_ms: 2000 }),
      alarm({ id: "closed-unacked", opened_at_ms: 1000, closed_at_ms: 1500 }),
    ]
    const ids = sortAlarms(input).map((a) => a.id)
    expect(ids).toEqual(["closed-unacked", "open-early", "open-late", "open-acked", "closed-acked"])
    expect(input[0].id).toBe("closed-acked") // the input is not reordered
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
    ])
    expect([...looks]).toEqual([["x", "unacknowledged"], ["y", "acknowledged"]])
  })
})
