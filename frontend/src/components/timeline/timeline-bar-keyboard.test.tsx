import { fireEvent, render } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { TimelineBar } from "./timeline-bar"

// The real slider (the other test file mocks it): Base UI commits a keyboard move at once, so no send is ever
// left pending for a Replay to race.
const T0 = 1_792_889_400_000
const onReview = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  onReview.mockClear()
})
afterEach(() => vi.useRealTimers())

it("sends a keyboard move at once, so a Replay always lands after it", () => {
  render(
    <TimelineBar
      range={{ fromMs: T0, toMs: T0 + 700_000 }}
      spans={[]}
      reviewAtMs={T0 + 300_000}
      timeZone="Europe/Berlin"
      onReview={onReview}
    />,
  )
  fireEvent.keyDown(document.querySelector("input[type=range]")!, { key: "ArrowRight" })
  expect(onReview).toHaveBeenCalledTimes(1) // no timer advanced
  expect(onReview).toHaveBeenCalledWith(T0 + 301_000)
})
