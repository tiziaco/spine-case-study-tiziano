import { render, screen } from "@testing-library/react"
import L, { type PathOptions } from "leaflet"
import type { ReactNode } from "react"
import { expect, it, vi } from "vitest"

import type { Sensor } from "@/lib/api/site"
import { sensorBootingStyle, sensorSilentStyle, sensorStyle } from "@/lib/map-style"

import { SensorMarkers } from "./sensor-markers"

// Leaflet needs a real browser layout: the test checks what the markers are given.
vi.mock("react-leaflet", () => ({
  CircleMarker: (props: { children: ReactNode; pathOptions: PathOptions }) => (
    <div
      data-testid="marker"
      data-fill={props.pathOptions.fillColor}
      data-stroke={props.pathOptions.color}
      data-dash={props.pathOptions.dashArray ?? ""}
    >
      {props.children}
    </div>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const towerE: Sensor = { id: "tower-e", kind: "camera", name: "Tower E", lat: 48.3116, lon: 11.9242 }
const rf2: Sensor = { id: "rf-2", kind: "rf", name: "RF 2", lat: 48.31, lon: 11.91 }

it.each([
  ["with no entry", []],
  ["that is ok", [{ sensor: "tower-e", state: "ok" as const, since_ms: 0 }]],
])("draws a sensor %s as today", (_name, states) => {
  render(<SensorMarkers sensors={[towerE]} states={states} />)
  expect(screen.getByTestId("marker")).toHaveAttribute("data-fill", sensorStyle.camera.fillColor)
  expect(screen.getByTestId("marker")).toHaveTextContent(/^tower-e$/)
})

it("draws a booting sensor hollow, in its kind's colour, and says so", () => {
  render(<SensorMarkers sensors={[rf2]} states={[{ sensor: "rf-2", state: "booting", since_ms: 0 }]} />)
  const marker = screen.getByTestId("marker")
  expect(marker).toHaveAttribute("data-fill", "#ffffff")
  expect(marker).toHaveAttribute("data-stroke", sensorStyle.rf.color)
  expect(sensorBootingStyle.rf.fillColor).toBe("#ffffff")
  expect(marker).toHaveTextContent("rf-2 · booting")
})

it("draws a silent sensor grey and dashed, and says so", () => {
  render(<SensorMarkers sensors={[towerE, rf2]} states={[{ sensor: "tower-e", state: "silent", since_ms: 0 }]} />)
  const [silent, ok] = screen.getAllByTestId("marker")
  expect(silent).toHaveAttribute("data-fill", sensorSilentStyle.fillColor)
  expect(silent).toHaveAttribute("data-dash", sensorSilentStyle.dashArray as string)
  expect(silent).toHaveTextContent("tower-e · silent")
  expect(ok).toHaveAttribute("data-fill", sensorStyle.rf.fillColor)
})

// react-leaflet restyles a marker with Leaflet's setStyle, which keeps every option the new style leaves out. So each
// style a silent sensor can go back to must clear the dash itself, or the marker stays dashed after it recovers.
it.each([
  ["ok camera", sensorStyle.camera],
  ["ok rf", sensorStyle.rf],
  ["booting camera", sensorBootingStyle.camera],
  ["booting rf", sensorBootingStyle.rf],
])("drops the silent dash when a sensor goes back to %s", (_name, style) => {
  const marker = L.circleMarker([0, 0], sensorSilentStyle).setStyle(style)
  expect(marker.options.dashArray).toBeFalsy()
})
