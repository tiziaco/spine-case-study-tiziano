import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

import { type Alarm, type AlarmLabels, queueGroups, useAcknowledgeAlarm } from "@/lib/api/alarms"
import type { TimelineRange } from "@/lib/api/picture"
import type { Site } from "@/lib/api/site"
import { messages } from "@/lib/messages"

import { AlarmQueue } from "./alarm-queue"

vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAcknowledgeAlarm: vi.fn(),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

const T0 = 1_792_889_400_000
const site: Site = {
  timezone: "Europe/Berlin",
  zones: ["Fuel store", "Restricted core", "Gate", "Yard", "Depot"].map((name, i) => ({
    id: `z${i}`,
    name,
    alarm_classes: ["person"],
    buffer_m: 0,
    geometry: { type: "Polygon", coordinates: [] },
    buffer_geometry: null,
  })),
  sensors: [],
}
const base: Alarm = {
  id: "x", zone_id: "z0", object_id: "o", object_class: "person",
  opened_at_ms: T0, last_seen_at_ms: T0, closed_at_ms: null, close_reason: null,
  sensors: ["tower-e"], lat: 48.31, lon: 11.92, ack: null,
}
const ack = { operator: "Tiziano", acked_at: "2026-10-25T01:11:00Z", acked_at_ms: T0 + 60_000 }
const at = T0 + 600_000
const u1: Alarm = { ...base, id: "u1", zone_id: "z0", opened_at_ms: T0 + 10_000, closed_at_ms: T0 + 30_000, close_reason: "left" }
const u2: Alarm = { ...base, id: "u2", zone_id: "z1", opened_at_ms: T0 + 20_000 }
const h: Alarm = { ...base, id: "h", zone_id: "z2", opened_at_ms: T0 + 5_000, ack }
const c1: Alarm = { ...base, id: "c1", zone_id: "z3", opened_at_ms: T0 + 1_000, closed_at_ms: T0 + 40_000, close_reason: "lost", ack }
const c2: Alarm = { ...base, id: "c2", zone_id: "z4", opened_at_ms: T0 + 2_000, closed_at_ms: T0 + 50_000, close_reason: "left", ack }
const all = [c1, h, u2, c2, u1]
const LABELS: AlarmLabels = new Map([["c1", 1], ["c2", 2], ["h", 3], ["u1", 4], ["u2", 5]])
const range: TimelineRange = { fromMs: T0, toMs: at }

beforeEach(() => {
  vi.mocked(useAcknowledgeAlarm).mockReturnValue({ mutate: vi.fn(), isPending: false } as unknown as ReturnType<
    typeof useAcknowledgeAlarm
  >)
})
const show = (alarms: Alarm[] | undefined, props: Partial<Parameters<typeof AlarmQueue>[0]> = {}) =>
  render(
    <AlarmQueue
      groups={alarms && queueGroups(alarms, at)}
      site={site}
      atMs={at}
      labels={LABELS}
      highlightedAlarmId={null}
      onHighlight={() => {}}
      onShowOnMap={() => {}}
      range={range}
      replayingAlarmId={null}
      onReplay={() => {}}
      nextDetecting={[]}
      {...props}
    />,
  )
const section = (heading: string) => screen.getByRole("heading", { name: heading }).closest("section")!
const replayButton = (label: number) => screen.getByRole("button", { name: messages.alarms.replayAlarm(label) })
const openClosed = () => fireEvent.click(screen.getByRole("button", { name: messages.alarms.closedGroup(2) }))

it("shows a skeleton while the alarms load", () => {
  const { container } = show(undefined)
  expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument()
  expect(screen.queryByRole("article")).not.toBeInTheDocument()
})

it("says there is nothing to acknowledge, and no alarms at all", () => {
  show([])
  expect(screen.getByText(messages.alarms.nothingToAck)).toBeInTheDocument()
  expect(screen.getByText(messages.alarms.none)).toBeInTheDocument()
})

it("puts the oldest unacknowledged alarm in the card and the rest under Waiting", () => {
  show(all)
  expect(screen.getByRole("heading", { name: messages.alarms.nextUp })).toBeInTheDocument()
  expect(screen.getByRole("article")).toHaveTextContent("Fuel store")
  const waiting = section(messages.alarms.waiting(1))
  expect(within(waiting).getAllByRole("listitem")).toHaveLength(1)
  expect(waiting).toHaveTextContent("Restricted core")
  expect(within(waiting).getByRole("button", { name: messages.alarms.ack })).toBeInTheDocument()
})

// A double-click on a row's Ack: the first click acknowledges it, the row moves to In hand and the next one slides
// up under the pointer. The second click (click count 2) must not acknowledge that one unseen.
it("acknowledges from a row's Ack on a single click, and ignores the second click of a double-click", () => {
  const mutate = vi.fn()
  vi.mocked(useAcknowledgeAlarm).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<
    typeof useAcknowledgeAlarm
  >)
  show(all)
  const rowAck = within(section(messages.alarms.waiting(1))).getByRole("button", { name: messages.alarms.ack })
  fireEvent.click(rowAck, { detail: 2 })
  expect(mutate).not.toHaveBeenCalled()
  fireEvent.click(rowAck, { detail: 1 })
  expect(mutate).toHaveBeenCalledTimes(1)
  expect(mutate.mock.calls[0][0]).toEqual({ alarmId: "u2", operator: expect.any(String) })
})

it("lists acknowledged open alarms under In hand, without an Ack button", () => {
  show(all)
  const inHand = section(messages.alarms.inHand(1))
  expect(inHand).toHaveTextContent("Gate")
  expect(inHand).toHaveTextContent("acknowledged by Tiziano at 02:51:00 GMT+2")
  expect(within(inHand).queryByRole("button", { name: messages.alarms.ack })).not.toBeInTheDocument()
})

it("says what In hand is for while it is empty", () => {
  show([u1])
  expect(section(messages.alarms.inHand(0))).toHaveTextContent(messages.alarms.inHandEmpty)
})

it("folds closed alarms, newest first, under one button", () => {
  show(all)
  expect(screen.queryByText("Depot")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: messages.alarms.closedGroup(2) }))
  const rows = screen.getAllByRole("listitem").filter((li) => li.dataset.group === "closed")
  expect(rows.map((li) => li.dataset.alarm)).toEqual(["c2", "c1"])
  expect(rows[1]).toHaveTextContent("lost at 02:50:40 GMT+2")
})

it("numbers rows with their labels", () => {
  show(all)
  expect(screen.getByLabelText(messages.alarms.label(4))).toHaveTextContent("4")
  expect(screen.getByLabelText(messages.alarms.label(5))).toHaveTextContent("5")
})

it("names each row's object in a pill", () => {
  show(all)
  const row = within(section(messages.alarms.waiting(1))).getByRole("listitem")
  expect(within(row).getByText(messages.objectClass.person)).toBeInTheDocument()
})

it("marks the highlighted row, and highlights from a row", () => {
  const onHighlight = vi.fn()
  show(all, { highlightedAlarmId: "u2", onHighlight })
  const row = within(section(messages.alarms.waiting(1))).getByRole("listitem")
  expect(row).toHaveAttribute("data-highlighted", "true")
  expect(screen.getByRole("article")).toHaveAttribute("data-highlighted", "false")
  fireEvent.mouseEnter(row)
  expect(onHighlight).toHaveBeenLastCalledWith("u2", true)
  fireEvent.mouseLeave(row)
  expect(onHighlight).toHaveBeenLastCalledWith("u2", false)
})

it("shows a zone missing from the site by its id", () => {
  show([{ ...u1, zone_id: "old-zone" }])
  expect(screen.getByRole("article")).toHaveTextContent("old-zone")
})

it("clears the highlight when the hovered card's alarm is acknowledged and another takes the card", () => {
  const onHighlight = vi.fn()
  const { rerender } = show([u1, u2], { onHighlight })
  fireEvent.mouseEnter(screen.getByRole("article"))
  expect(onHighlight).toHaveBeenLastCalledWith("u1", true)
  const acked = { ...u1, ack } // u1 acknowledged: it is closed, so it goes to Closed; u2 takes the card
  rerender(
    <AlarmQueue
      groups={queueGroups([acked, u2], at)}
      site={site}
      atMs={at}
      labels={LABELS}
      highlightedAlarmId="u1"
      onHighlight={onHighlight}
      onShowOnMap={() => {}}
      range={range}
      replayingAlarmId={null}
      onReplay={() => {}}
      nextDetecting={[]}
    />,
  )
  expect(screen.getByRole("article")).toHaveTextContent("Restricted core")
  expect(onHighlight).toHaveBeenLastCalledWith("u1", false)
})

it("keeps its Ack button red in every state of the outline button", () => {
  show(all)
  const ackButton = within(section(messages.alarms.waiting(1))).getByRole("button", { name: messages.alarms.ack })
  for (const cls of ["text-alarm-text", "hover:text-alarm-text", "dark:border-alarm/60"]) expect(ackButton).toHaveClass(cls)
  for (const cls of ["hover:text-foreground", "dark:border-input"]) expect(ackButton).not.toHaveClass(cls)
})

it("offers Replay on the card and on every row, pressed only for the replayed alarm", () => {
  const onReplay = vi.fn()
  show(all, { replayingAlarmId: "u2", onReplay })
  openClosed()
  const pressed = (label: number) => replayButton(label).getAttribute("aria-pressed")
  expect([1, 2, 3, 4, 5].map(pressed)).toEqual(["false", "false", "false", "false", "true"])
  // On the card, between Acknowledge and Show on map.
  const card = within(screen.getByRole("article")).getAllByRole("button")
  expect(card.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
    messages.alarms.acknowledge,
    messages.alarms.replayAlarm(4),
    messages.alarms.showOnMap,
  ])
  // On a row, before Ack; alone on an acknowledged row.
  const waiting = within(section(messages.alarms.waiting(1))).getAllByRole("button")
  expect(waiting.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([messages.alarms.replayAlarm(5), messages.alarms.ack])
  expect(within(section(messages.alarms.inHand(1))).getAllByRole("button")).toEqual([replayButton(3)])
  fireEvent.click(replayButton(3))
  expect(onReplay).toHaveBeenCalledWith(h)
})

it("disables Replay for an alarm that opened before the timeline's left end", () => {
  const onReplay = vi.fn()
  show(all, { range: { fromMs: T0 + 3_000, toMs: at }, onReplay }) // c1 and c2 opened before it
  openClosed()
  for (const label of [1, 2]) expect(replayButton(label)).toHaveAttribute("aria-disabled", "true")
  for (const label of [3, 4, 5]) expect(replayButton(label)).not.toHaveAttribute("aria-disabled", "true")
  fireEvent.click(replayButton(1))
  expect(onReplay).not.toHaveBeenCalled()
})

it("replays an alarm from a click on its card or row, outside its buttons", () => {
  const onReplay = vi.fn()
  show(all, { onReplay })
  fireEvent.click(screen.getByText("Fuel store")) // u1's zone, on the card
  expect(onReplay).toHaveBeenLastCalledWith(u1)
  fireEvent.click(within(section(messages.alarms.waiting(1))).getByText("Restricted core")) // u2's row
  expect(onReplay).toHaveBeenLastCalledWith(u2)
  expect(screen.getByRole("article")).toHaveClass("cursor-pointer")
  expect(within(section(messages.alarms.waiting(1))).getByRole("listitem")).toHaveClass("cursor-pointer")
})

it("leaves a click on a button inside the card or row to that button alone", () => {
  const onReplay = vi.fn()
  const onShowOnMap = vi.fn()
  show(all, { onReplay, onShowOnMap })
  const card = within(screen.getByRole("article"))
  fireEvent.click(card.getByRole("button", { name: messages.alarms.acknowledge }))
  fireEvent.click(card.getByRole("button", { name: messages.alarms.showOnMap }))
  fireEvent.click(within(section(messages.alarms.waiting(1))).getByRole("button", { name: messages.alarms.ack }))
  expect(onShowOnMap).toHaveBeenCalledTimes(1)
  expect(onReplay).not.toHaveBeenCalled()
  fireEvent.click(replayButton(4)) // once, from the button, not again from the card
  expect(onReplay).toHaveBeenCalledTimes(1)
})

it("does nothing on a click on the card or row of an alarm that cannot be replayed", () => {
  const onReplay = vi.fn()
  show(all, { range: { fromMs: T0 + 3_000, toMs: at }, onReplay }) // c1 and c2 opened before it
  openClosed()
  const row = screen.getByText("Yard").closest("li")! // c1's
  fireEvent.click(row)
  expect(onReplay).not.toHaveBeenCalled()
  expect(row).not.toHaveClass("cursor-pointer")
})

it("rings the replayed alarm's row while nothing is hovered", () => {
  show(all, { highlightedAlarmId: "u2", replayingAlarmId: "u2" }) // the screen passes the focused alarm
  expect(within(section(messages.alarms.waiting(1))).getByRole("listitem")).toHaveAttribute("data-highlighted", "true")
  expect(replayButton(5)).toHaveAttribute("aria-pressed", "true")
})

it("keeps a row's duration and time on one line, and never truncates the class", () => {
  show(all)
  const row = within(section(messages.alarms.waiting(1))).getByRole("listitem")
  expect(within(row).getByText("9 min 40 s")).toHaveClass("whitespace-nowrap")
  expect(within(row).getByText(/GMT\+2/)).toHaveClass("whitespace-nowrap")
  expect(within(row).getByText("Restricted core")).toHaveClass("truncate")
  expect(within(row).getByText(messages.objectClass.person)).not.toHaveClass("truncate")
  expect(within(row).getByText(messages.objectClass.person)).toHaveClass("whitespace-nowrap")
})
