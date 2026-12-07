import { describe, expect, it } from "vitest"

import { focusedAlarmId } from "./highlight"

const T = 1_792_889_400_000

describe("focusedAlarmId", () => {
  it("is the hovered alarm, else the replayed one, else none", () => {
    const review = { atMs: T, alarmId: "a1" }
    expect(focusedAlarmId({ kind: "alarm", id: "a2" }, review)).toBe("a2")
    expect(focusedAlarmId(null, review)).toBe("a1")
    expect(focusedAlarmId({ kind: "sensor", id: "rf-1" }, review)).toBe("a1")
    expect(focusedAlarmId(null, { atMs: T, alarmId: null })).toBeNull()
    expect(focusedAlarmId(null, null)).toBeNull()
  })
})
