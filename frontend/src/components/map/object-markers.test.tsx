import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import type { DivIcon, PathOptions } from "leaflet"
import { expect, it, vi } from "vitest"

import type { Alarm } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { messages } from "@/lib/messages"

import { ObjectMarkers } from "./object-markers"

// Leaflet needs a real browser layout: the test checks what the markers are given.
vi.mock("react-leaflet", () => ({
  CircleMarker: (props: { children: ReactNode; pathOptions: PathOptions; radius: number }) => (
    <div data-testid="alarmed" data-fill={props.pathOptions.fillColor} data-radius={props.radius}>
      {props.children}
    </div>
  ),
  Marker: (props: { children: ReactNode; icon: DivIcon }) => (
    <div data-testid="marker" data-icon={props.icon.options.className}>
      {props.children}
    </div>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const drone: PictureObject = {
  id: "a3f9c2e1-1",
  object_class: "drone",
  lat: 48.31,
  lon: 11.91,
  sensors: ["rf-1", "tower-e", "tower-n"],
  last_seen_ms: 1000,
}
const droneAlarm: Alarm = {
  id: "a3f9c2e1-a1",
  zone_id: "restricted-core",
  object_id: drone.id,
  object_class: "drone",
  opened_at_ms: 0,
  last_seen_at_ms: 0,
  closed_at_ms: null,
  close_reason: null,
  sensors: ["rf-1"],
  lat: 48.31,
  lon: 11.91,
  ack: null,
}
const person: PictureObject = { ...drone, id: "a3f9c2e1-2", object_class: "person", sensors: ["tower-s"] }

it("draws one marker per object and names every sensor that sees it", () => {
  render(<ObjectMarkers objects={[drone, person]} alarmed={new Map()} />)
  expect(screen.getAllByTestId("marker")).toHaveLength(2)
  expect(screen.getByText(messages.map.object("drone", ["rf-1", "tower-e", "tower-n"]))).toBeInTheDocument()
})

it("draws each class by its shape", () => {
  render(<ObjectMarkers objects={[drone, person]} alarmed={new Map()} />)
  const [droneMarker, personMarker] = screen.getAllByTestId("marker")
  expect(droneMarker).toHaveAttribute("data-icon", "map-object map-object--drone")
  expect(personMarker).toHaveAttribute("data-icon", "map-object map-object--person")
})

it("does not draw an alarmed object as a plain object", () => {
  render(<ObjectMarkers objects={[drone, person]} alarmed={new Map([[drone.id, { alarm: droneAlarm, look: "unacknowledged" }]])} />)
  expect(screen.getAllByTestId("marker")).toHaveLength(1)
  expect(screen.getByTestId("marker")).toHaveAttribute("data-icon", "map-object map-object--person")
  expect(screen.getByTestId("alarmed")).toBeInTheDocument()
})
