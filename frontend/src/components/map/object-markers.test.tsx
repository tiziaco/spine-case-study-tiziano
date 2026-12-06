import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, it, vi } from "vitest"

import type { PictureObject } from "@/lib/api/picture"
import { messages } from "@/lib/messages"

import { ObjectMarkers } from "./object-markers"

// Leaflet needs a real browser layout: the test checks what the markers are given.
vi.mock("react-leaflet", () => ({
  CircleMarker: ({ children }: { children: ReactNode }) => <div data-testid="marker">{children}</div>,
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
const person: PictureObject = { ...drone, id: "a3f9c2e1-2", object_class: "person", sensors: ["tower-s"] }

it("draws one marker per object and names every sensor that sees it", () => {
  render(<ObjectMarkers objects={[drone, person]} />)
  expect(screen.getAllByTestId("marker")).toHaveLength(2)
  expect(screen.getByText(messages.map.object("drone", ["rf-1", "tower-e", "tower-n"]))).toBeInTheDocument()
})
