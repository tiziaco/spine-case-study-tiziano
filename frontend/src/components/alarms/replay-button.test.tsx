import { act, fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import { messages } from "@/lib/messages"

import { ReplayButton } from "./replay-button"

const T0 = 1_792_889_400_000
const show = (props: Partial<Parameters<typeof ReplayButton>[0]> = {}) =>
  render(<ReplayButton label={4} startMs={T0} pressed={false} size="sm" onReplay={() => {}} {...props} />)
const button = () => screen.getByRole("button", { name: messages.alarms.replayAlarm(4) })

it("replays on click, named for its alarm", () => {
  const onReplay = vi.fn()
  show({ onReplay })
  fireEvent.click(screen.getByRole("button", { name: "Replay alarm 4" }))
  expect(onReplay).toHaveBeenCalledTimes(1)
})

it("shows whether it is the replayed alarm", () => {
  const { rerender } = show({ pressed: true })
  expect(button()).toHaveAttribute("aria-pressed", "true")
  rerender(<ReplayButton label={4} startMs={T0} pressed={false} size="sm" onReplay={() => {}} />)
  expect(button()).toHaveAttribute("aria-pressed", "false")
})

it("cannot replay with no start, and says why on focus", async () => {
  const onReplay = vi.fn()
  show({ startMs: null, onReplay })
  fireEvent.click(button())
  expect(onReplay).not.toHaveBeenCalled()
  expect(screen.queryByText(messages.alarms.replayUnavailable)).not.toBeInTheDocument()
  act(() => button().focus())
  expect(document.activeElement).toBe(button())
  expect(await screen.findByText(messages.alarms.replayUnavailable)).toBeInTheDocument()
})
