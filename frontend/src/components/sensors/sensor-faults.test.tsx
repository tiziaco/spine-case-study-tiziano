import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import type { SensorHealth } from "@/lib/api/picture"
import { messages } from "@/lib/messages"

import { SensorFaults } from "./sensor-faults"

const T0 = 1_792_889_400_000 // 02:50:00 GMT+2; summer time ends 10 minutes later
const s = (seconds: number) => T0 + seconds * 1000
const silent: SensorHealth = { sensor: "tower-e", state: "silent", since_ms: T0 + 1_110_080 }
const booting: SensorHealth = { sensor: "rf-2", state: "booting", since_ms: s(456) }
const show = (props: Partial<Parameters<typeof SensorFaults>[0]>) =>
  render(<SensorFaults faults={[silent]} atMs={s(1151)} timeZone="Europe/Berlin" review={false} {...props} />)

it("renders nothing with no faults", () => {
  const { container } = show({ faults: [] })
  expect(container).toBeEmptyDOMElement()
})

it("names a silent sensor, the site time it went silent and how long ago on the live clock", () => {
  show({})
  expect(screen.getByText("tower-e · silent")).toBeInTheDocument()
  expect(screen.getByText("since 02:08:30 GMT+1 · 40 s")).toBeInTheDocument()
})

it("names a booting sensor", () => {
  show({ faults: [booting], atMs: s(457) })
  expect(screen.getByText("rf-2 · booting")).toBeInTheDocument()
  expect(screen.getByText("since 02:57:36 GMT+2 · 1 s")).toBeInTheDocument()
})

it("lists the faults in the order given", () => {
  show({ faults: [booting, silent] })
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    expect.stringContaining("rf-2 · booting"),
    expect.stringContaining("tower-e · silent"),
  ])
})

it("is headed Sensors, and Sensors · live in review", () => {
  const { unmount } = show({})
  expect(screen.getByRole("heading", { name: messages.sensors.title })).toBeInTheDocument()
  unmount()
  show({ review: true })
  expect(screen.getByRole("heading", { name: messages.sensors.titleLive })).toBeInTheDocument()
})

it("shows 0 s when the live picture has no clock", () => {
  show({ atMs: null })
  expect(screen.getByText("since 02:08:30 GMT+1 · 0 s")).toBeInTheDocument()
})
