import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { type Alarm, useAlarms } from "@/lib/api/alarms"
import { useEventStream } from "@/lib/api/events"
import { useHealth } from "@/lib/api/health"
import { type Picture, type PictureObject, usePicture } from "@/lib/api/picture"
import { type Site, useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/events")
vi.mock("@/lib/api/health")
vi.mock("@/lib/api/picture")
vi.mock("@/lib/api/site")
// The pure functions stay real: the screen derives the map's highlight with them.
vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAlarms: vi.fn(),
  useAcknowledgeAlarm: () => ({ mutate: vi.fn(), isPending: false }), // the rows need it; this test does not ack
}))
// Leaflet needs a real browser layout; the screen test only checks what the map is given.
vi.mock("@/components/map/site-map", () => ({
  SiteMap: ({ site, objects, alarmed }: { site: Site; objects: PictureObject[]; alarmed: Map<string, unknown> }) => (
    <div data-testid="site-map">
      {site.timezone} · {objects.length} objects · {alarmed.size} alarmed
    </div>
  ),
}))

const site: Site = { timezone: "Europe/Berlin", zones: [], sensors: [] }
const picture = (at_ms: number | null, objects: PictureObject[]): Picture => ({
  at_ms,
  oldest_at_ms: null,
  objects,
  sensors: [],
})

function mockHealth(state: Partial<ReturnType<typeof useHealth>>) {
  vi.mocked(useHealth).mockReturnValue({ isPending: false, isSuccess: false, ...state } as ReturnType<
    typeof useHealth
  >)
}

function mockSite(state: Partial<ReturnType<typeof useSite>>) {
  vi.mocked(useSite).mockReturnValue({ isPending: false, isError: false, isSuccess: false, ...state } as ReturnType<typeof useSite>)
}

function mockStream(status: ReturnType<typeof useEventStream>["status"]) {
  vi.mocked(useEventStream).mockReturnValue({ status, freshAt: null })
}

function mockAlarms(state: Partial<ReturnType<typeof useAlarms>>) {
  vi.mocked(useAlarms).mockReturnValue({ isPending: true, ...state } as ReturnType<typeof useAlarms>)
}

function mockPicture(state: Partial<ReturnType<typeof usePicture>>) {
  vi.mocked(usePicture).mockReturnValue({ isPending: true, ...state } as ReturnType<typeof usePicture>)
}

describe("OperatorScreen", () => {
  beforeEach(() => {
    mockHealth({ isPending: true })
    mockSite({ isPending: true })
    mockStream("connecting")
    mockPicture({})
    mockAlarms({})
    localStorage.clear()
  })

  it("shows the backend as up", () => {
    mockHealth({ isSuccess: true })
    render(<OperatorScreen />)
    expect(screen.getByText(messages.status.ok)).toBeInTheDocument()
  })

  it("shows the backend as unreachable", () => {
    mockHealth({ isError: true })
    render(<OperatorScreen />)
    expect(screen.getByText(messages.status.down)).toBeInTheDocument()
  })

  it("shows a skeleton, not the map, while the site loads", () => {
    const { container } = render(<OperatorScreen />)
    expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument()
    expect(screen.queryByTestId("site-map")).not.toBeInTheDocument()
  })

  it("opens the stream once the site has loaded, and reads the picture once connected", () => {
    render(<OperatorScreen />)
    expect(useEventStream).toHaveBeenLastCalledWith({ enabled: false })
    expect(usePicture).toHaveBeenLastCalledWith({ enabled: false })
    expect(useAlarms).toHaveBeenLastCalledWith({ enabled: false })

    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    render(<OperatorScreen />)
    expect(useEventStream).toHaveBeenLastCalledWith({ enabled: true })
    expect(usePicture).toHaveBeenLastCalledWith({ enabled: true })
    expect(useAlarms).toHaveBeenLastCalledWith({ enabled: true })
  })

  it("renders the map with no objects until the picture has loaded", () => {
    mockSite({ isSuccess: true, data: site })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("Europe/Berlin · 0 objects")
  })

  it("renders the picture's objects on the map", () => {
    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    const drone: PictureObject = { id: "a3f9c2e1-1", object_class: "drone", lat: 0, lon: 0, sensors: ["rf-1"], last_seen_ms: 0 }
    mockPicture({ isPending: false, data: picture(0, [drone]) })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 objects")
  })

  it("shows the alarm panel's empty state", () => {
    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    mockAlarms({ isPending: false, data: [] })
    render(<OperatorScreen />)
    expect(screen.getByText(messages.alarms.none)).toBeInTheDocument()
  })

  it("highlights the object an open alarm points at", () => {
    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    const drone: PictureObject = {
      id: "a3f9c2e1-1",
      object_class: "drone",
      lat: 0,
      lon: 0,
      sensors: ["rf-1"],
      last_seen_ms: 0,
    }
    const alarm: Alarm = {
      id: "a3f9c2e1-a1",
      zone_id: "restricted-core",
      object_id: drone.id,
      object_class: "drone",
      opened_at_ms: 0,
      last_seen_at_ms: 0,
      closed_at_ms: null,
      close_reason: null,
      sensors: ["rf-1"],
      lat: 0,
      lon: 0,
      ack: null,
    }
    mockPicture({ isPending: false, data: picture(0, [drone]) })
    mockAlarms({ isPending: false, data: [alarm] })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 alarmed")
  })

  it("asks for the operator's name, then shows and keeps it", () => {
    render(<OperatorScreen />)
    expect(screen.getByText(messages.operator.missing)).toBeInTheDocument()
    fireEvent.change(screen.getByRole("textbox", { name: messages.operator.label }), { target: { value: "Tiziano" } })
    expect(screen.getByText(messages.operator.recording("Tiziano"))).toBeInTheDocument()
    expect(localStorage.getItem("operator")).toBe("Tiziano")
  })

  it("shows the connection banner while reconnecting", () => {
    mockStream("reconnecting")
    render(<OperatorScreen />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.reconnecting)
  })

  it("says the map is unavailable when the site fails to load", () => {
    mockSite({ isError: true })
    render(<OperatorScreen />)
    expect(screen.getByText(messages.map.unavailable)).toBeInTheDocument()
    expect(screen.queryByTestId("site-map")).not.toBeInTheDocument()
  })
})
