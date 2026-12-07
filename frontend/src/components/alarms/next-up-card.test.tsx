import { fireEvent, render, screen, within } from "@testing-library/react"
import { toast } from "sonner"
import { beforeEach, expect, it, vi } from "vitest"

import { type Alarm, useAcknowledgeAlarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { OPERATOR } from "@/lib/operator"
import { formatSiteTime } from "@/lib/time"
import { keyboardFocus } from "@/test/keyboard-focus"

import { NextUpCard } from "./next-up-card"

vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAcknowledgeAlarm: vi.fn(),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

const T0 = 1_792_889_400_000
const TZ = "Europe/Berlin"
const open: Alarm = {
  id: "a3f9c2e1-a5", zone_id: "fuel-store", object_id: "a3f9c2e1-212", object_class: "person",
  opened_at_ms: T0 + 555_000, last_seen_at_ms: T0 + 626_000, closed_at_ms: null, close_reason: null,
  sensors: ["tower-e", "tower-n"], lat: 48.31428, lon: 11.92495, ack: null,
}
const mutate = vi.fn()
beforeEach(() => {
  mutate.mockReset()
  vi.mocked(useAcknowledgeAlarm).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<
    typeof useAcknowledgeAlarm
  >)
})
const show = (props: Partial<Parameters<typeof NextUpCard>[0]> = {}) =>
  render(
    <NextUpCard
      alarm={open}
      label={4}
      zoneName="Fuel store"
      timeZone={TZ}
      atMs={T0 + 627_000}
      highlighted={false}
      onHighlight={() => {}}
      onShowOnMap={() => {}}
      replayStartMs={T0 + 552_000}
      replaying={false}
      onReplay={() => {}}
      detecting={["tower-e"]}
      {...props}
    />,
  )

it("shows the zone, entered time in site time and the duration to the picture clock", () => {
  show()
  const card = screen.getByRole("article")
  expect(card).toHaveTextContent("Fuel store")
  expect(card).toHaveTextContent(messages.alarms.entered("02:59:15 GMT+2"))
  expect(card).toHaveTextContent("1 min 12 s")
  expect(screen.getByLabelText(messages.alarms.label(4))).toHaveTextContent("4")
})

it("names the object in a pill, and says it is inside the zone while the alarm is open", () => {
  show()
  expect(screen.getByText(messages.objectClass.person)).toBeInTheDocument()
  const status = screen.getByText(messages.alarms.status.inside)
  expect(status.closest("[data-look]")).toHaveAttribute("data-look", "inside")
  expect(screen.getByRole("article")).toHaveTextContent(messages.alarms.unacknowledged)
})

it("lists who saw it as chips in id order, filled while detecting now", () => {
  show({ alarm: { ...open, sensors: ["tower-n", "rf-1", "tower-e"] }, detecting: ["tower-e"] })
  const chips = within(screen.getByRole("list", { name: messages.alarms.seenByCaption })).getAllByRole("listitem")
  expect(chips.map((c) => c.textContent)).toEqual(["rf-1", "tower-e", "tower-n"])
  expect(screen.getByLabelText(messages.alarms.sensorChip("tower-e", true))).toHaveAttribute("data-detecting", "true")
  expect(screen.getByLabelText(messages.alarms.sensorChip("rf-1", false))).toHaveAttribute("data-detecting", "false")
})
it("shows plain chips in review", () => {
  show({ detecting: null })
  expect(screen.getByRole("list", { name: messages.alarms.seenByCaption }).querySelector('[data-detecting="true"]')).toBeNull()
  expect(screen.queryByLabelText(messages.alarms.sensorChip("tower-e", false))).toBeNull()
})
it("keeps the entered time on one line", () => {
  show()
  expect(screen.getByText("02:59:15 GMT+2")).toHaveClass("whitespace-nowrap")
})

it("acknowledges as the signed-in operator and toasts", () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: messages.alarms.acknowledge }))
  const [variables, options] = mutate.mock.calls[0]
  expect(variables).toEqual({ alarmId: open.id, operator: OPERATOR })
  options.onSuccess()
  expect(toast.success).toHaveBeenCalledWith(messages.alarms.acknowledged)
})

it("shows the alarm on the map from its own button", () => {
  const onShowOnMap = vi.fn()
  show({ onShowOnMap })
  fireEvent.click(screen.getByRole("button", { name: messages.alarms.showOnMap }))
  expect(onShowOnMap).toHaveBeenCalledWith(open)
  expect(mutate).not.toHaveBeenCalled()
})

it("highlights its pin while hovered or with keyboard focus", () => {
  const onHighlight = vi.fn()
  show({ onHighlight })
  const card = screen.getByRole("article")
  fireEvent.mouseEnter(card)
  expect(onHighlight).toHaveBeenLastCalledWith(open.id, true)
  fireEvent.mouseLeave(card)
  expect(onHighlight).toHaveBeenLastCalledWith(open.id, false)
  onHighlight.mockClear()
  fireEvent.focus(screen.getByRole("button", { name: messages.alarms.acknowledge })) // left by a click: not highlighted
  expect(onHighlight).not.toHaveBeenCalled()
  fireEvent.blur(screen.getByRole("button", { name: messages.alarms.acknowledge }))
  keyboardFocus(screen.getByRole("button", { name: messages.alarms.acknowledge }))
  expect(onHighlight).toHaveBeenLastCalledWith(open.id, true)
  fireEvent.blur(screen.getByRole("button", { name: messages.alarms.acknowledge }))
  expect(onHighlight).toHaveBeenLastCalledWith(open.id, false)
})

it("says how long ago a closed, unacknowledged alarm's object left, and stops the duration at the close", () => {
  const closedAt = open.opened_at_ms + 22_000
  show({ alarm: { ...open, closed_at_ms: closedAt, close_reason: "left" }, atMs: open.opened_at_ms + 300_000 })
  const card = screen.getByRole("article")
  const status = screen.getByText(messages.alarms.status.left("4 min 38 s"))
  expect(status.closest("[data-look]")).toHaveAttribute("data-look", "left")
  expect(card).toHaveTextContent("22 s")
  expect(card).not.toHaveTextContent("5 min 0 s")
  expect(card).toHaveTextContent(messages.alarms.unacknowledged)
  expect(card).not.toHaveTextContent(messages.alarms.closedAt("left", formatSiteTime(closedAt, TZ)))
  expect(screen.getByRole("button", { name: messages.alarms.acknowledge })).toBeEnabled()
})

it("says when it left when there is no picture clock", () => {
  const closedAt = open.opened_at_ms + 22_000
  show({ alarm: { ...open, closed_at_ms: closedAt, close_reason: "left" }, atMs: null })
  expect(screen.getByText(messages.alarms.status.leftAt(formatSiteTime(closedAt, TZ)))).toBeInTheDocument()
})

it.each(["lost", "interrupted"] as const)("says when an alarm closed as %s, in grey", (reason) => {
  const closedAt = open.opened_at_ms + 22_000
  show({ alarm: { ...open, closed_at_ms: closedAt, close_reason: reason }, atMs: open.opened_at_ms + 300_000 })
  const status = screen.getByText(messages.alarms.status[reason](formatSiteTime(closedAt, TZ)))
  expect(status.closest("[data-look]")).toHaveAttribute("data-look", "ended")
})

// A double-click on Acknowledge: the first click acknowledges A, the next alarm takes the card in the same place,
// and the second click (click count 2) must not acknowledge it unseen. A single click is taken at once, on a new card
// too: nothing is dropped without a sign.
it("ignores the second click of a double-click on Acknowledge, and takes a single click or Enter (click count 0)", () => {
  show()
  const button = screen.getByRole("button", { name: messages.alarms.acknowledge })
  fireEvent.click(button, { detail: 2 })
  expect(mutate).not.toHaveBeenCalled()
  fireEvent.click(button, { detail: 0 })
  expect(mutate).toHaveBeenCalledTimes(1)
  fireEvent.click(button, { detail: 1 })
  expect(mutate).toHaveBeenCalledTimes(2)
})
