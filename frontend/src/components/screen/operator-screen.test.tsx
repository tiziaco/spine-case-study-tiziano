import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useEventStream } from "@/lib/api/events"
import { useHealth } from "@/lib/api/health"
import { type PictureObject, usePicture } from "@/lib/api/picture"
import { type Site, useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/events")
vi.mock("@/lib/api/health")
vi.mock("@/lib/api/picture")
vi.mock("@/lib/api/site")
// Leaflet needs a real browser layout; the screen test only checks what the map is given.
vi.mock("@/components/map/site-map", () => ({
  SiteMap: ({ site, objects }: { site: Site; objects: PictureObject[] }) => (
    <div data-testid="site-map">
      {site.timezone} · {objects.length} objects
    </div>
  ),
}))

const site: Site = { timezone: "Europe/Berlin", zones: [], sensors: [] }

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

function mockPicture(state: Partial<ReturnType<typeof usePicture>>) {
  vi.mocked(usePicture).mockReturnValue({ isPending: true, ...state } as ReturnType<typeof usePicture>)
}

describe("OperatorScreen", () => {
  beforeEach(() => {
    mockHealth({ isPending: true })
    mockSite({ isPending: true })
    mockStream("connecting")
    mockPicture({})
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

    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    render(<OperatorScreen />)
    expect(useEventStream).toHaveBeenLastCalledWith({ enabled: true })
    expect(usePicture).toHaveBeenLastCalledWith({ enabled: true })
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
    mockPicture({ isPending: false, data: { at_ms: 0, objects: [drone] } })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 objects")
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
