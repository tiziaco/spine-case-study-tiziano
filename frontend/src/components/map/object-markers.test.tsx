import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import type { DivIcon } from "leaflet"
import { fireEvent } from "@testing-library/react"
import { expect, it, vi } from "vitest"

import type { Alarm } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { objectGlyph } from "@/lib/object-glyph"

import { ObjectMarkers } from "./object-markers"

// Leaflet needs a real browser layout: the test checks what the markers are given.
vi.mock("react-leaflet", () => ({
  Marker: (props: {
    children: ReactNode
    icon: DivIcon
    eventHandlers?: { mouseover?: () => void; mouseout?: () => void; click?: () => void }
  }) => (
    <div
      data-testid="marker"
      data-icon={props.icon.options.className}
      data-html={props.icon.options.html as string}
      data-size={String(props.icon.options.iconSize)}
      onMouseEnter={() => props.eventHandlers?.mouseover?.()}
      onMouseLeave={() => props.eventHandlers?.mouseout?.()}
      onClick={() => props.eventHandlers?.click?.()}
    >
      {props.children}
    </div>
  ),
  Tooltip: ({ children, permanent, className }: { children: ReactNode; permanent?: boolean; className?: string }) => (
    <span data-testid="tooltip" data-permanent={permanent ? "true" : undefined} data-class={className}>
      {children}
    </span>
  ),
}))

const drone: PictureObject = {
  id: "a3f9c2e1-1",
  object_class: "drone",
  lat: 48.31,
  lon: 11.91,
  sensors: ["rf-1", "tower-e", "tower-n"],
  fresh_sensors: ["rf-1", "tower-e", "tower-n"],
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

const alarm = (id: string, object: PictureObject, opened_at_ms = 0): Alarm => ({ ...droneAlarm, id, object_id: object.id, opened_at_ms })
const AT = 10_000
type Props = Parameters<typeof ObjectMarkers>[0]
const show = (props: Partial<Props> = {}) =>
  render(
    <ObjectMarkers
      objects={[drone, person]}
      alarmed={new Map()}
      labels={new Map()}
      nextAlarmId={null}
      highlightedAlarmId={null}
      focusedObjectId={null}
      focusedLabel={null}
      atMs={AT}
      onHighlight={() => {}}
      canSelect={() => true}
      onSelect={() => {}}
      {...props}
    />,
  )
// The drone has alarm 4, the Next up one; the person alarm 5.
const pinned = (props: Partial<Props> = {}) =>
  show({
    alarmed: new Map([
      [drone.id, { alarm: alarm("a4", drone), look: "unacknowledged" as const }],
      [person.id, { alarm: alarm("a5", person), look: "acknowledged" as const }],
    ]),
    labels: new Map([["a4", 4], ["a5", 5]]),
    nextAlarmId: "a4",
    ...props,
  })

it("draws one marker per object and names every sensor that sees it", () => {
  show()
  expect(screen.getAllByTestId("marker")).toHaveLength(2)
  expect(screen.getByText(messages.map.object("drone", ["rf-1", "tower-e", "tower-n"]))).toBeInTheDocument()
})

it("draws each class by its shape", () => {
  show()
  const [droneMarker, personMarker] = screen.getAllByTestId("marker")
  expect(droneMarker).toHaveAttribute("data-icon", "map-object map-object--drone")
  expect(personMarker).toHaveAttribute("data-icon", "map-object map-object--person")
  expect(droneMarker).toHaveAttribute("data-html", objectGlyph.drone)
  expect(personMarker).toHaveAttribute("data-html", objectGlyph.person)
})

it("draws every class at the same size, the bird too", () => {
  show({ objects: [drone, person, { ...person, id: "b7", object_class: "bird" }] })
  for (const marker of screen.getAllByTestId("marker")) expect(marker).toHaveAttribute("data-size", "14,14")
})

it("draws an alarmed object as a numbered pin", () => {
  pinned()
  const [dronePin, personPin] = screen.getAllByTestId("marker")
  expect(dronePin).toHaveAttribute("data-icon", "alarm-pin alarm-pin--unacknowledged")
  expect(dronePin).toHaveAttribute("data-html", "4")
  expect(personPin).toHaveAttribute("data-icon", "alarm-pin alarm-pin--acknowledged")
  expect(personPin).toHaveAttribute("data-html", "5")
})

it("shows the Next up pin's label above it, and the others' on hover only", () => {
  pinned()
  const [nextTip, otherTip] = screen.getAllByTestId("tooltip")
  expect(nextTip).toHaveAttribute("data-permanent", "true")
  expect(nextTip).toHaveTextContent(messages.alarms.pinLabel("drone", "10 s"))
  expect(otherTip).not.toHaveAttribute("data-permanent")
  expect(otherTip).toHaveTextContent(messages.alarms.pinLabel("person", "10 s"))
})

it("draws an object that left its zone with the left look, labelled with how long ago it left", () => {
  const left: Alarm = { ...alarm("a4", drone), closed_at_ms: AT - 6_000, close_reason: "left" }
  pinned({ alarmed: new Map([[drone.id, { alarm: left, look: "left" as const }]]) })
  expect(screen.getAllByTestId("marker")[0]).toHaveAttribute("data-icon", "alarm-pin alarm-pin--left")
  const tip = screen.getAllByTestId("tooltip")[0]
  expect(tip).toHaveTextContent(messages.alarms.pinLeftLabel("drone", "6 s"))
  expect(tip).toHaveAttribute("data-class", "alarm-label alarm-label--left")
})

it("rings and labels the highlighted pin", () => {
  pinned({ highlightedAlarmId: "a5" })
  const [dronePin, personPin] = screen.getAllByTestId("marker")
  expect(personPin.dataset.icon).toContain("alarm-pin--ring")
  expect(dronePin.dataset.icon).not.toContain("alarm-pin--ring")
  expect(screen.getAllByTestId("tooltip")[1]).toHaveAttribute("data-permanent", "true")
})

it("highlights the row from the pin", () => {
  const onHighlight = vi.fn()
  pinned({ onHighlight })
  const [dronePin] = screen.getAllByTestId("marker")
  fireEvent.mouseEnter(dronePin)
  expect(onHighlight).toHaveBeenLastCalledWith("a4", true)
  fireEvent.mouseLeave(dronePin)
  expect(onHighlight).toHaveBeenLastCalledWith("a4", false)
})

it("clears the highlight when a hovered pin goes away", () => {
  const onHighlight = vi.fn()
  const { rerender } = pinned({ onHighlight })
  fireEvent.mouseEnter(screen.getAllByTestId("marker")[0])
  expect(onHighlight).toHaveBeenLastCalledWith("a4", true)
  rerender(
    <ObjectMarkers
      objects={[person]}
      alarmed={new Map([[person.id, { alarm: alarm("a5", person), look: "acknowledged" as const }]])}
      labels={new Map([["a4", 4], ["a5", 5]])}
      nextAlarmId="a4"
      highlightedAlarmId="a4"
      focusedObjectId={null}
      focusedLabel={null}
      atMs={AT}
      onHighlight={onHighlight}
      canSelect={() => true}
      onSelect={() => {}}
    />,
  )
  expect(onHighlight).toHaveBeenLastCalledWith("a4", false)
})

it("selects the alarm from a click on its pin, and says so on hover", () => {
  const onSelect = vi.fn()
  pinned({ onSelect })
  const [dronePin, personPin] = screen.getAllByTestId("marker")
  fireEvent.click(personPin)
  expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a5" }))
  fireEvent.click(dronePin)
  expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a4" }))
  expect(screen.getAllByTestId("tooltip")[1]).toHaveTextContent(messages.alarms.pinSelectHint)
})

it("does nothing on a click on a pin that cannot be selected, and gives no hint", () => {
  const onSelect = vi.fn()
  pinned({ onSelect, canSelect: (alarm) => alarm.id !== "a5" })
  fireEvent.click(screen.getAllByTestId("marker")[1])
  expect(onSelect).not.toHaveBeenCalled()
  expect(screen.getAllByTestId("tooltip")[1]).not.toHaveTextContent(messages.alarms.pinSelectHint)
})

it("rings and labels the focused object before its alarm opens, and never fades it", () => {
  show({ focusedObjectId: drone.id, focusedLabel: 4 })
  const [droneMarker, personMarker] = screen.getAllByTestId("marker")
  expect(droneMarker).toHaveAttribute("data-icon", "map-object map-object--drone map-object--focused")
  expect(droneMarker.dataset.icon).not.toContain("alarm-pin")
  expect(personMarker).toHaveAttribute("data-icon", "map-object map-object--person")
  const tip = screen.getByText(messages.map.alarmTarget(4))
  expect(tip).toHaveAttribute("data-permanent", "true")
})

it("draws the focused object without a label when its number is unknown", () => {
  show({ focusedObjectId: drone.id, focusedLabel: null })
  expect(screen.getAllByTestId("marker")[0].dataset.icon).toContain("map-object--focused")
  expect(screen.queryByText(/^Alarm /)).not.toBeInTheDocument()
})

it("rings a focused object that is pinned for another alarm", () => {
  // The pin is alarm 5 (the person's); alarm 4 is focused and shows the person.
  pinned({ focusedObjectId: person.id, focusedLabel: 4 })
  const [dronePin, personPin] = screen.getAllByTestId("marker")
  expect(personPin.dataset.icon).toContain("alarm-pin--ring")
  expect(dronePin.dataset.icon).not.toContain("alarm-pin--ring")
  expect(screen.getAllByTestId("tooltip")[1]).toHaveAttribute("data-permanent", "true")
})

it("draws objects as before with nothing focused", () => {
  show()
  const [droneMarker] = screen.getAllByTestId("marker")
  expect(droneMarker.dataset.icon).not.toContain("focused")
  screen.getAllByTestId("tooltip").forEach((tip) => expect(tip).not.toHaveAttribute("data-permanent"))
})
