import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useHealth } from "@/lib/api/health"
import { type Site, useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/health")
vi.mock("@/lib/api/site")
// Leaflet needs a real browser layout; the screen test only checks that the map gets the site.
vi.mock("@/components/map/site-map", () => ({
  SiteMap: ({ site }: { site: Site }) => <div data-testid="site-map">{site.timezone}</div>,
}))

const site: Site = { timezone: "Europe/Berlin", zones: [], sensors: [] }

function mockHealth(state: Partial<ReturnType<typeof useHealth>>) {
  vi.mocked(useHealth).mockReturnValue({ isPending: false, isSuccess: false, ...state } as ReturnType<
    typeof useHealth
  >)
}

function mockSite(state: Partial<ReturnType<typeof useSite>>) {
  vi.mocked(useSite).mockReturnValue({ isPending: false, isError: false, ...state } as ReturnType<typeof useSite>)
}

describe("OperatorScreen", () => {
  beforeEach(() => {
    mockHealth({ isPending: true })
    mockSite({ isPending: true })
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

  it("renders the map once the site has loaded", () => {
    mockSite({ isSuccess: true, data: site })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("Europe/Berlin")
  })

  it("says the map is unavailable when the site fails to load", () => {
    mockSite({ isError: true })
    render(<OperatorScreen />)
    expect(screen.getByText(messages.map.unavailable)).toBeInTheDocument()
    expect(screen.queryByTestId("site-map")).not.toBeInTheDocument()
  })
})
