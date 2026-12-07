import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import type { SensorHealth } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"
import { keyboardFocus } from "@/test/keyboard-focus"

import { SensorStatus } from "./sensor-status"

const T0 = 1_792_889_400_000 // 02:50:00 GMT+2; summer time ends 10 minutes later
const s = (seconds: number) => T0 + seconds * 1000
const TZ = "Europe/Berlin"
const ok = (sensor: string): SensorHealth => ({ sensor, state: "ok", since_ms: T0 })
const silent: SensorHealth = { sensor: "tower-e", state: "silent", since_ms: T0 + 1_110_080 }
const booting: SensorHealth = { sensor: "rf-2", state: "booting", since_ms: s(1149) }
const allOk = ["rf-1", "rf-2", "tower-e", "tower-n", "tower-s", "tower-w"].map(ok)
// sensorRows' order: problems first, oldest first, then the ok ones by id.
const someDown = [silent, booting, ...["rf-1", "tower-n", "tower-s", "tower-w"].map(ok)]

const show = (props: Partial<Parameters<typeof SensorStatus>[0]> = {}) =>
  render(<SensorStatus rows={allOk} atMs={s(1151)} timeZone={TZ} stale={false} onHighlight={() => {}} {...props} />)
const pill = () => screen.getByRole("button", { name: /^Sensors/ })
const open = () => fireEvent.click(pill())

it("says how many sensors are ok, in grey while all are", () => {
  show()
  expect(pill()).toHaveTextContent(messages.sensors.pill(6, 6))
  expect(pill()).not.toHaveClass("text-caution")
})

it("turns amber and counts the ones that are not", () => {
  show({ rows: someDown })
  expect(pill()).toHaveTextContent(messages.sensors.pill(4, 6))
  expect(pill()).toHaveClass("text-caution")
})

it("lists every sensor on click, problems first, with since when and how long", async () => {
  show({ rows: someDown })
  open()
  const items = within(await screen.findByRole("list")).getAllByRole("listitem")
  expect(items.map((li) => li.dataset.sensor)).toEqual(["tower-e", "rf-2", "rf-1", "tower-n", "tower-s", "tower-w"])
  expect(items[0]).toHaveTextContent(messages.sensors.state.silent)
  expect(items[0]).toHaveTextContent(
    messages.sensors.since(formatSiteTime(silent.since_ms, TZ), formatDuration(silent.since_ms, s(1151))),
  )
  expect(items[0]).toHaveTextContent("since 02:08:30 GMT+1 · 40 s")
  expect(items[1]).toHaveTextContent(messages.sensors.state.booting)
  expect(items[2]).toHaveTextContent(messages.sensors.state.ok)
  expect(items[2]).not.toHaveTextContent("since")
})

it("highlights a sensor while its row is hovered or has keyboard focus", async () => {
  const onHighlight = vi.fn()
  show({ rows: someDown, onHighlight })
  open()
  const row = within(await screen.findByRole("list")).getAllByRole("listitem")[0]
  fireEvent.mouseEnter(row)
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", true)
  fireEvent.mouseLeave(row)
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", false)
  onHighlight.mockClear()
  fireEvent.focus(row) // the focus a click leaves: not highlighted
  expect(onHighlight).not.toHaveBeenCalled()
  fireEvent.blur(row)
  keyboardFocus(row)
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", true)
  fireEvent.blur(row)
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", false)
})

it("shows no count with no live picture", () => {
  show({ rows: [], atMs: null })
  expect(pill()).toHaveTextContent(/^Sensors$/)
  expect(pill()).not.toHaveTextContent("0 of 0")
})

it("is grey and says last known while the connection is down", async () => {
  show({ rows: someDown, stale: true })
  expect(pill()).not.toHaveClass("text-caution")
  open()
  expect(await screen.findByText(messages.sensors.lastKnown(formatSiteTime(s(1151), TZ)))).toBeInTheDocument()
})

it("clears the highlight when the list closes under the pointer", async () => {
  const onHighlight = vi.fn()
  show({ rows: someDown, onHighlight })
  open()
  fireEvent.mouseEnter(within(await screen.findByRole("list")).getAllByRole("listitem")[0])
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", true)
  fireEvent.keyDown(screen.getByRole("list"), { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("list")).not.toBeInTheDocument())
  expect(onHighlight).toHaveBeenLastCalledWith("tower-e", false)
})

it("stays amber while hovered, open, and in the dark theme", () => {
  show({ rows: someDown })
  for (const cls of ["hover:text-caution", "aria-expanded:text-caution", "dark:border-caution/60"]) expect(pill()).toHaveClass(cls)
  for (const cls of ["hover:text-foreground", "aria-expanded:text-foreground", "dark:border-input"]) {
    expect(pill()).not.toHaveClass(cls)
  }
})
