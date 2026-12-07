import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, it, vi } from "vitest"

import type { Sensor } from "@/lib/api/site"
import { messages } from "@/lib/messages"

import { SensorMarkers } from "./sensor-markers"

// Leaflet needs a real browser layout: the test checks what the markers are given. The class and the dash must be
// top-level props, Leaflet's options when the marker is created: react-leaflet applies `pathOptions` with setStyle
// after the path exists, and Leaflet reads `className` only when it creates the path.
let mounts = 0
vi.mock("react-leaflet", async () => {
  const { useState } = await import("react")
  return {
    CircleMarker: (props: { children: ReactNode; className?: string; dashArray?: string }) => {
      const [mount] = useState(() => ++mounts) // a new number each time the marker is created
      return (
        <div data-testid="marker" data-class={props.className} data-dash={props.dashArray ?? ""} data-mount={mount}>
          {props.children}
        </div>
      )
    },
    Tooltip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  }
})

const towerE: Sensor = { id: "tower-e", kind: "camera", name: "Tower E", lat: 48.3116, lon: 11.9242 }
const rf2: Sensor = { id: "rf-2", kind: "rf", name: "RF 2", lat: 48.31, lon: 11.91 }

it.each([
  ["with no entry", []],
  ["that is ok", [{ sensor: "tower-e", state: "ok" as const, since_ms: 0 }]],
])("draws a sensor %s as ok, labelled with its id", (_name, states) => {
  render(<SensorMarkers sensors={[towerE]} states={states} highlightedIds={[]} />)
  const marker = screen.getByTestId("marker")
  expect(marker.dataset.class?.split(" ")).toEqual(["map-sensor", "map-sensor--ok"])
  expect(marker).toHaveAttribute("data-dash", "")
  expect(marker).toHaveTextContent(/^tower-e$/)
})

it("draws a booting sensor in the booting look, and says so", () => {
  render(<SensorMarkers sensors={[rf2]} states={[{ sensor: "rf-2", state: "booting", since_ms: 0 }]} highlightedIds={[]} />)
  const marker = screen.getByTestId("marker")
  expect(marker.dataset.class).toContain("map-sensor--booting")
  expect(marker).toHaveAttribute("data-dash", "")
  expect(marker).toHaveTextContent(messages.map.sensor("rf-2", "booting"))
})

it("draws a silent sensor dashed, and says so", () => {
  render(
    <SensorMarkers sensors={[towerE, rf2]} states={[{ sensor: "tower-e", state: "silent", since_ms: 0 }]} highlightedIds={[]} />,
  )
  const [silent, ok] = screen.getAllByTestId("marker")
  expect(silent.dataset.class).toContain("map-sensor--silent")
  expect(silent).toHaveAttribute("data-dash", "3 3")
  expect(silent).toHaveTextContent("tower-e · silent")
  expect(ok.dataset.class).toContain("map-sensor--ok")
})

it("marks every highlighted sensor", () => {
  const rf1: Sensor = { ...rf2, id: "rf-1", name: "RF 1" }
  render(
    <SensorMarkers
      sensors={[towerE, rf1, rf2]}
      states={[{ sensor: "rf-1", state: "booting", since_ms: 0 }]}
      highlightedIds={["tower-e", "rf-1"]}
    />,
  )
  const [tower, booting, other] = screen.getAllByTestId("marker")
  expect(tower.dataset.class).toContain("map-sensor--highlighted")
  expect(booting.dataset.class?.split(" ")).toEqual(["map-sensor", "map-sensor--booting", "map-sensor--highlighted"])
  expect(other.dataset.class).not.toContain("map-sensor--highlighted")
})

// Leaflet sets a path's class only when it creates it, so a new look needs a new marker. That also drops the silent
// dash when a sensor recovers.
it("creates the marker again when its state or highlight changes, and only then", () => {
  const silentStates = [{ sensor: "tower-e", state: "silent" as const, since_ms: 0 }]
  const { rerender } = render(<SensorMarkers sensors={[towerE]} states={silentStates} highlightedIds={[]} />)
  const mount = () => screen.getByTestId("marker").dataset.mount
  const first = mount()
  rerender(<SensorMarkers sensors={[towerE]} states={[...silentStates]} highlightedIds={[]} />)
  expect(mount()).toBe(first)
  rerender(<SensorMarkers sensors={[towerE]} states={[{ ...silentStates[0], state: "ok" }]} highlightedIds={[]} />)
  const second = mount()
  expect(second).not.toBe(first)
  expect(screen.getByTestId("marker")).toHaveAttribute("data-dash", "")
  rerender(<SensorMarkers sensors={[towerE]} states={[{ ...silentStates[0], state: "ok" }]} highlightedIds={["tower-e"]} />)
  expect(mount()).not.toBe(second)
})
