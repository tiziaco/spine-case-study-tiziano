import { render } from "@testing-library/react"
import { type LatLng, type Map as LeafletMap, Polyline } from "leaflet"
import { createRef } from "react"
import { MapContainer } from "react-leaflet"
import { expect, it } from "vitest"

import type { PictureObject } from "@/lib/api/picture"
import type { Sensor } from "@/lib/api/site"

import { SensorLines } from "./sensor-lines"

// A real map: jsdom has SVG, so Leaflet draws the paths. Their points are read back from the map's layers.
const towerE: Sensor = { id: "tower-e", kind: "camera", name: "Tower E", lat: 48.3116, lon: 11.9242 }
const rf1: Sensor = { id: "rf-1", kind: "rf", name: "RF 1", lat: 48.305, lon: 11.905 }
const rf2: Sensor = { id: "rf-2", kind: "rf", name: "RF 2", lat: 48.31, lon: 11.91 }
const drone: PictureObject = {
  id: "a3f9c2e1-1",
  object_class: "drone",
  lat: 48.309,
  lon: 11.915,
  sensors: ["rf-1", "rf-2", "tower-e"],
  fresh_sensors: ["tower-e", "rf-1"],
  last_seen_ms: 0,
}

type Props = Parameters<typeof SensorLines>[0]
const map = createRef<LeafletMap>()
const inMap = (props: Props) => (
  <MapContainer ref={map} center={[48.31, 11.91]} zoom={16}>
    <SensorLines {...props} />
  </MapContainer>
)
const show = (props: Partial<Props> = {}) =>
  render(inMap({ sensors: [towerE, rf1, rf2], object: drone, alarmId: "a1", ...props }))
const lines = () => document.querySelectorAll("path.map-sensor-line")
const points = () => {
  const found: [number, number][][] = []
  map.current?.eachLayer((layer) => {
    if (layer instanceof Polyline) found.push((layer.getLatLngs() as LatLng[]).map((p) => [p.lat, p.lng]))
  })
  return found
}

it("draws one dashed line per sensor detecting the object, from the sensor to the object", () => {
  show()
  expect(lines()).toHaveLength(2)
  for (const line of lines()) {
    expect(line).toHaveAttribute("stroke-dasharray", "5 4")
    expect(line).not.toHaveClass("leaflet-interactive") // never takes the pointer from the zones under it
  }
  expect(points()).toEqual([
    [[towerE.lat, towerE.lon], [drone.lat, drone.lon]],
    [[rf1.lat, rf1.lon], [drone.lat, drone.lon]],
  ])
})

it("draws nothing with no object", () => {
  show({ object: null })
  expect(lines()).toHaveLength(0)
})

it("skips a sensor the site does not know", () => {
  show({ object: { ...drone, fresh_sensors: ["tower-e", "radar-9"] } })
  expect(lines()).toHaveLength(1)
  expect(points()).toEqual([[[towerE.lat, towerE.lon], [drone.lat, drone.lon]]])
})

// The class never changes, so a line is never created again: it follows the object every second in place.
it("moves the line with the object, in place", () => {
  const { rerender } = show({ object: { ...drone, fresh_sensors: ["tower-e"] } })
  const line = lines()[0]
  rerender(inMap({ sensors: [towerE], object: { ...drone, fresh_sensors: ["tower-e"], lat: 48.3 }, alarmId: "a1" }))
  expect(lines()[0]).toBe(line)
  expect(points()).toEqual([[[towerE.lat, towerE.lon], [48.3, drone.lon]]])
})
