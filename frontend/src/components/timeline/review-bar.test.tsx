import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import type { Picture } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { ReviewBar } from "./review-bar"

const T0 = 1_792_889_400_000
const T = T0 + 131_000 // 02:52:11 GMT+2
const LATER = T0 + 220_000 // 02:53:40 GMT+2
const frame = (at_ms: number | null): Picture => ({ at_ms, oldest_at_ms: T0, objects: [], sensors: [] })
const onBackToLive = vi.fn()
const show = (props: Partial<Parameters<typeof ReviewBar>[0]>) =>
  render(
    <ReviewBar
      reviewAtMs={T}
      picture={frame(T)}
      loading={false}
      failed={false}
      replayingLabel={null}
      liveAtMs={T0 + 629_000}
      timeZone="Europe/Berlin"
      onBackToLive={onBackToLive}
      {...props}
    />,
  )

describe("ReviewBar", () => {
  it.each([
    ["a save at T", {}, "Picture from 02:52:11 GMT+2 · 8 min 18 s ago"],
    ["a save older than T", { reviewAtMs: LATER }, "Picture from 02:52:11 GMT+2 · none saved at 02:53:40 GMT+2"],
    ["no save at or before T", { picture: frame(null) }, "No picture saved for 02:52:11 GMT+2"],
    ["the first read in flight", { picture: undefined }, "Loading 02:52:11 GMT+2…"],
    ["the next frame loading", { reviewAtMs: LATER, loading: true }, "Picture from 02:52:11 GMT+2 · 8 min 18 s ago · Loading…"],
    ["the next frame loading over an empty one", { picture: frame(null), loading: true }, "Loading 02:52:11 GMT+2…"],
    ["a failed read", { picture: undefined, failed: true }, "The picture for 02:52:11 GMT+2 could not be loaded"],
    ["no live clock", { liveAtMs: null }, "Picture from 02:52:11 GMT+2"],
  ])("%s", (_name, props, text) => {
    show(props)
    // The tag says "Review" once, inside the status so it is announced; the text does not repeat it.
    const status = screen.getByRole("status")
    expect(status.firstElementChild?.textContent).toBe(messages.review.tag)
    expect(status.lastElementChild?.textContent).toBe(text)
  })
  it("names the replayed alarm before the picture", () => {
    show({ replayingLabel: 4 })
    expect(screen.getByRole("status").lastElementChild?.textContent).toBe(
      "Replaying alarm 4 · Picture from 02:52:11 GMT+2 · 8 min 18 s ago",
    )
  })
  it("names no alarm when review was entered by dragging", () => {
    show({ replayingLabel: null })
    expect(screen.getByRole("status")).not.toHaveTextContent(messages.review.replaying(4))
  })
  it("is framed in the review blue", () => {
    show({})
    expect(screen.getByRole("status").parentElement).toHaveClass("border-review")
  })
  it("has the one button back to live", () => {
    show({})
    fireEvent.click(screen.getByRole("button", { name: "Back to live" }))
    expect(onBackToLive).toHaveBeenCalledTimes(1)
  })
})
