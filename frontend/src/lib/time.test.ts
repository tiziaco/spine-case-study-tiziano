import { describe, expect, it } from "vitest"

import { formatDuration, formatSiteTime, roundToSecond } from "./time"

const T0 = 1_792_889_400_000 // the recording's start: 02:50:00 GMT+2 in Europe/Berlin
const BERLIN = "Europe/Berlin"

describe("formatSiteTime", () => {
  it("shows the site's time with its offset, across the end of daylight saving", () => {
    // The fuel-store alarm: opens 555 s in, closes 648 s in. The offset changes at 600 s.
    expect(formatSiteTime(T0 + 555_000, BERLIN)).toBe("02:59:15 GMT+2")
    expect(formatSiteTime(T0 + 600_000, BERLIN)).toBe("02:00:00 GMT+1")
    expect(formatSiteTime(T0 + 648_000, BERLIN)).toBe("02:00:48 GMT+1")
  })
  it("uses the zone it is given, not the browser's", () => {
    expect(formatSiteTime(T0, "Asia/Tokyo")).toBe("09:50:00 GMT+9")
  })
  it("is for display only: the later time can read as the earlier one", () => {
    const earlier = T0 + 555_000 // 02:59:15 GMT+2
    const later = T0 + 676_000 // 02:01:16 GMT+1
    expect(formatSiteTime(earlier, BERLIN) > formatSiteTime(later, BERLIN)).toBe(true)
    expect(earlier < later).toBe(true) // sorting and durations use the epoch value
  })
})

describe("formatDuration", () => {
  it.each([
    [T0 + 555_000, T0 + 648_000, "1 min 33 s"], // 93 s, across the offset change
    [0, 42_000, "42 s"],
    [0, 60_000, "1 min 0 s"],
    [0, 999, "0 s"],
    [5_000, 3_000, "0 s"], // a clock that restarted behind the alarm: never negative
  ])("from %i to %i is %s", (from, to, text) => {
    expect(formatDuration(from, to)).toBe(text)
  })
})

describe("roundToSecond", () => {
  it.each([
    [T0 + 131_499, T0 + 131_000],
    [T0 + 131_500, T0 + 132_000],
    [T0, T0],
  ])("%i is %i", (ms, second) => {
    expect(roundToSecond(ms)).toBe(second)
  })
})
