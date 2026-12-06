import { fireEvent, render, screen, within } from "@testing-library/react"
import { toast } from "sonner"
import { beforeEach, expect, it, vi } from "vitest"

import { type Alarm, useAcknowledgeAlarm } from "@/lib/api/alarms"
import type { Site } from "@/lib/api/site"
import { messages } from "@/lib/messages"

import { AlarmList } from "./alarm-list"

vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAcknowledgeAlarm: vi.fn(),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

const T0 = 1_792_889_400_000
const site: Site = {
  timezone: "Europe/Berlin",
  zones: [
    {
      id: "fuel-store",
      name: "Fuel store",
      alarm_classes: ["person"],
      buffer_m: 0,
      geometry: { type: "Polygon", coordinates: [] },
      buffer_geometry: null,
    },
  ],
  sensors: [],
}
const open: Alarm = {
  id: "a3f9c2e1-a5", zone_id: "fuel-store", object_id: "a3f9c2e1-212", object_class: "person",
  opened_at_ms: T0 + 555_000, last_seen_at_ms: T0 + 626_000, closed_at_ms: null, close_reason: null,
  sensors: ["tower-e", "tower-n"], lat: 48.31428, lon: 11.92495, ack: null,
}
const ack = { operator: "Tiziano", acked_at: "2026-10-25T01:11:00Z", acked_at_ms: T0 + 660_000 }
const mutate = vi.fn()
beforeEach(() => {
  mutate.mockReset()
  vi.mocked(useAcknowledgeAlarm).mockReturnValue({ mutate, isPending: false } as unknown as ReturnType<
    typeof useAcknowledgeAlarm
  >)
})
const show = (alarms: Alarm[] | undefined, operator: string | null = "Tiziano") =>
  render(<AlarmList alarms={alarms} site={site} atMs={T0 + 627_000} operator={operator} />)

it("shows a skeleton, not a list, while the alarms load", () => {
  const { container } = show(undefined)
  expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument()
  expect(screen.queryByRole("list")).not.toBeInTheDocument()
})

it("says there are no alarms", () => {
  show([])
  expect(screen.getByText(messages.alarms.none)).toBeInTheDocument()
})

it("shows an open alarm in site time, its duration to the picture clock, where it is and who saw it", () => {
  show([open])
  expect(screen.getByText("person · Fuel store")).toBeInTheDocument()
  expect(screen.getByText("since 02:59:15 GMT+2 · 1 min 12 s")).toBeInTheDocument()
  expect(screen.getByText("48.31428, 11.92495 · tower-e, tower-n")).toBeInTheDocument()
  expect(screen.getByText(messages.alarms.open)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: messages.alarms.acknowledge })).toBeEnabled()
})

it("cannot acknowledge without an operator name", () => {
  show([open], null)
  expect(screen.getByRole("button", { name: messages.alarms.acknowledge })).toBeDisabled()
})

it("acknowledges as the operator and confirms with a toast", () => {
  show([open])
  fireEvent.click(screen.getByRole("button", { name: messages.alarms.acknowledge }))
  const [variables, options] = mutate.mock.calls[0]
  expect(variables).toEqual({ alarmId: "a3f9c2e1-a5", operator: "Tiziano" })
  options.onSuccess()
  expect(toast.success).toHaveBeenCalledWith(messages.alarms.acknowledged)
})

it("shows a closed alarm with its reason, a duration that stops at the close, and still the button", () => {
  show([{ ...open, closed_at_ms: T0 + 648_000, close_reason: "left" }])
  expect(screen.getByText("since 02:59:15 GMT+2 · 1 min 33 s")).toBeInTheDocument()
  expect(screen.getByText("left at 02:00:48 GMT+1")).toBeInTheDocument()
  expect(screen.getByText(messages.alarms.closed)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: messages.alarms.acknowledge })).toBeInTheDocument()
})

it("shows who acknowledged, at the picture-clock time, and no button", () => {
  show([{ ...open, ack }])
  expect(screen.getByText("acknowledged by Tiziano at 02:01:00 GMT+1")).toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})

it("drops a closed, acknowledged alarm 15 minutes after it closed", () => {
  const closed = T0 + 648_000
  render(
    <AlarmList
      alarms={[{ ...open, closed_at_ms: closed, close_reason: "left", ack }]}
      site={site}
      atMs={closed + 900_001}
      operator="Tiziano"
    />,
  )
  expect(screen.getByText(messages.alarms.none)).toBeInTheDocument()
})

it("shows the zone id when the site has no such zone", () => {
  show([{ ...open, zone_id: "old-zone" }])
  expect(screen.getByText("person · old-zone")).toBeInTheDocument()
})

it("lists the unacknowledged alarm first, even when the acknowledged one is older", () => {
  show([
    { ...open, id: "older-acked", opened_at_ms: T0 + 500_000, ack },
    { ...open, id: "newer", opened_at_ms: T0 + 555_000 },
  ])
  const [first] = screen.getAllByRole("listitem")
  expect(within(first).getByRole("button", { name: messages.alarms.acknowledge })).toBeInTheDocument()
})
