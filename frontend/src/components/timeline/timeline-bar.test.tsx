import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AlarmSpan } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"

import { TimelineBar } from "./timeline-bar"

type SliderProps = {
  value: number[]
  min: number
  max: number
  step: number
  disabled?: boolean
  onValueChange: (value: number[]) => void
  onValueCommitted: (value: number[]) => void
}
const slider = vi.hoisted(() => ({ props: undefined as SliderProps | undefined }))
vi.mock("@/components/ui/slider", () => ({
  Slider: (props: SliderProps) => {
    slider.props = props // the test moves and releases the thumb through these
    return <div data-testid="slider" />
  },
}))

const T0 = 1_792_889_400_000
const RANGE = { fromMs: T0, toMs: T0 + 700_000 }
const onReview = vi.fn()
const bar = (props: Partial<Parameters<typeof TimelineBar>[0]> = {}) => (
  <TimelineBar range={RANGE} spans={[]} reviewAtMs={null} timeZone="Europe/Berlin" onReview={onReview} {...props} />
)
const move = (ms: number) => act(() => slider.props!.onValueChange([ms]))
const release = () => act(() => slider.props!.onValueCommitted(slider.props!.value))
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

describe("TimelineBar", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    onReview.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it("covers the range in steps of one second", () => {
    render(bar())
    const { min, max, step, value } = slider.props!
    expect([min, max, step, value]).toEqual([RANGE.fromMs, RANGE.toMs, 1000, [RANGE.toMs]])
  })
  it("sends T once, 150 ms after the last move, rounded to the second", () => {
    render(bar())
    move(T0 + 100_000)
    wait(100)
    move(T0 + 131_499)
    wait(149)
    expect(onReview).not.toHaveBeenCalled()
    wait(1)
    expect(onReview.mock.calls).toEqual([[T0 + 131_000]])
  })
  it("sends at once on release, and nothing later", () => {
    render(bar())
    move(T0 + 131_000)
    release()
    wait(1000)
    expect(onReview.mock.calls).toEqual([[T0 + 131_000]])
  })
  it("returns to live when the thumb is released at the right end", () => {
    render(bar({ reviewAtMs: T0 + 131_000 }))
    move(RANGE.toMs)
    release()
    expect(onReview.mock.calls).toEqual([[null]])
  })
  it("still returns to live when the right end moved on while the thumb was held there", () => {
    const { rerender } = render(bar({ reviewAtMs: T0 + 131_000 }))
    move(RANGE.toMs)
    rerender(bar({ reviewAtMs: T0 + 131_000, range: { ...RANGE, toMs: RANGE.toMs + 10_000 } }))
    release()
    expect(onReview).toHaveBeenLastCalledWith(null)
  })
  it("follows the live clock without asking for review", () => {
    const { rerender } = render(bar())
    rerender(bar({ range: { ...RANGE, toMs: RANGE.toMs + 1000 } }))
    wait(1000)
    expect(slider.props!.value).toEqual([RANGE.toMs + 1000])
    expect(onReview).not.toHaveBeenCalled()
  })
  it("keeps the thumb at T in review while the clock moves on", () => {
    const { rerender } = render(bar({ reviewAtMs: T0 + 131_000 }))
    rerender(bar({ reviewAtMs: T0 + 131_000, range: { ...RANGE, toMs: RANGE.toMs + 1000 } }))
    expect(slider.props!.value).toEqual([T0 + 131_000])
  })
  it("puts the thumb at the left end when T is behind it, and still names T", () => {
    render(bar({ reviewAtMs: T0 - 5000 }))
    expect(slider.props!.value).toEqual([T0])
    expect(screen.getByText("02:49:55 GMT+2")).toBeInTheDocument()
  })
  it("labels both ends and the thumb in site time, across the offset change", () => {
    render(bar({ range: { fromMs: T0 + 599_000, toMs: T0 + 700_000 }, reviewAtMs: T0 + 600_000 }))
    expect(screen.getByText("02:59:59 GMT+2")).toBeInTheDocument() // the left end, 599 s in
    expect(screen.getByText("02:00:00 GMT+1")).toBeInTheDocument() // T, one second later
    expect(screen.getByRole("button", { name: messages.timeline.live })).toBeInTheDocument() // the right end
  })
  it("draws each alarm span in its lane with its number", () => {
    const spans: AlarmSpan[] = [
      { alarmId: "a", label: 4, startMs: T0, endMs: T0 + 350_000, open: false, lane: 0 },
      { alarmId: "b", label: 5, startMs: T0 + 100_000, endMs: T0 + 700_000, open: true, lane: 1 },
    ]
    render(bar({ spans }))
    const drawn = screen.getAllByTestId("alarm-span")
    expect(drawn.map((el) => [el.dataset.lane, el.textContent])).toEqual([["0", "4"], ["1", "5"]])
    expect(drawn[0].firstElementChild).toHaveClass("bg-fg-muted") // closed
    expect(drawn[1].firstElementChild).toHaveClass("bg-alarm") // open
  })
  it("draws no spans with no range", () => {
    const spans: AlarmSpan[] = [{ alarmId: "a", label: 4, startMs: T0, endMs: T0 + 1000, open: true, lane: 0 }]
    render(bar({ range: null, spans }))
    expect(screen.queryByTestId("alarm-span")).not.toBeInTheDocument()
  })
  it("goes back to live from the Live button, dropping a pending send", () => {
    render(bar({ reviewAtMs: T0 + 131_000 }))
    move(T0 + 200_000)
    fireEvent.click(screen.getByRole("button", { name: messages.timeline.live }))
    expect(onReview).toHaveBeenLastCalledWith(null)
    wait(1000)
    expect(onReview).toHaveBeenCalledTimes(1)
  })
  it("is disabled with no range", () => {
    render(bar({ range: null }))
    expect(slider.props!.disabled).toBe(true)
    expect(screen.queryByText(/GMT/)).not.toBeInTheDocument()
  })
  it("forgets a drag cut short by the range going away", () => {
    // The slider is replaced while disabled, so the release never comes (a feed reconnect, mid-drag).
    const { rerender } = render(bar())
    move(T0 + 131_000)
    rerender(bar({ range: null }))
    rerender(bar())
    expect(slider.props!.value).toEqual([RANGE.toMs]) // live: the thumb follows the right end again
    expect(screen.queryByText("02:52:11 GMT+2")).not.toBeInTheDocument()
  })
  it("drops a pending send when it unmounts", () => {
    const { unmount } = render(bar())
    move(T0 + 131_000)
    unmount()
    wait(1000)
    expect(onReview).not.toHaveBeenCalled()
  })
})
