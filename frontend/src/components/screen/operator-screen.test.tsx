import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { type Alarm, useAlarms } from "@/lib/api/alarms"
import { useEventStream } from "@/lib/api/events"
import { type Picture, type PictureObject, type SensorHealth, usePicture, useSnapshot } from "@/lib/api/picture"
import { type Site, useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/events")
vi.mock("@/lib/api/site")
// The pure functions stay real: the screen derives the map's highlight and the timeline's range with them.
vi.mock("@/lib/api/picture", async (original) => ({
  ...(await original<typeof import("@/lib/api/picture")>()),
  usePicture: vi.fn(),
  useSnapshot: vi.fn(),
}))
vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAlarms: vi.fn(),
  useAcknowledgeAlarm: () => ({ mutate: vi.fn(), isPending: false }), // the rows need it; this test does not ack
}))
// The Base UI slider hides its thumb until it can measure the layout, and jsdom has none: no element has the role
// "slider". The timeline bar has its own tests; here a button stands in for it and sends the T a test sets.
const timeline = vi.hoisted(() => ({ atMs: 0 }))
vi.mock("@/components/timeline/timeline-bar", () => ({
  TimelineBar: ({ onReview }: { onReview: (atMs: number | null) => void }) => (
    <button type="button" onClick={() => onReview(timeline.atMs)}>
      review
    </button>
  ),
}))
// Leaflet needs a real browser layout; the screen test only checks what the map is given.
vi.mock("@/components/map/site-map", () => ({
  SiteMap: ({
    site,
    objects,
    alarmed,
    sensorStates,
  }: {
    site: Site
    objects: PictureObject[]
    alarmed: Map<string, unknown>
    sensorStates: SensorHealth[]
  }) => (
    <div data-testid="site-map">
      {site.timezone} · {objects.length} objects · {alarmed.size} alarmed
      <span data-testid="map-sensors">
        {sensorStates
          .filter((x) => x.state !== "ok")
          .map((x) => `${x.sensor} ${x.state}`)
          .join(", ")}
      </span>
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
const T0 = 1_792_889_400_000
const s = (seconds: number) => T0 + seconds * 1000
const drone: PictureObject = { id: "a3f9c2e1-1", object_class: "drone", lat: 0, lon: 0, sensors: ["rf-1"], last_seen_ms: 0 }
const other: PictureObject = { ...drone, id: "a3f9c2e1-2" }
const frame = (at_ms: number | null, objects: PictureObject[]): Picture => ({ at_ms, oldest_at_ms: T0, objects, sensors: [] })
const openAlarm: Alarm = {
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
// The recording's first alarm, on the drone.
const first: Alarm = { ...openAlarm, object_id: drone.id, opened_at_ms: s(131), closed_at_ms: s(153), close_reason: "left" }
const silent: SensorHealth = { sensor: "tower-e", state: "silent", since_ms: T0 + 1_110_080 }
const booting: SensorHealth = { sensor: "rf-2", state: "booting", since_ms: s(1149) }
const sensing = (at_ms: number, sensors: SensorHealth[]): Picture => ({ ...frame(at_ms, []), sensors })
const block = () => screen.queryByRole("heading", { name: /^Sensors/ })

function mockSite(state: Partial<ReturnType<typeof useSite>>) {
  vi.mocked(useSite).mockReturnValue({
    isPending: false,
    isError: false,
    isSuccess: false,
    failureCount: 0,
    ...state,
  } as ReturnType<typeof useSite>)
}

function mockStream(status: ReturnType<typeof useEventStream>["status"], freshAt: number | null = null) {
  vi.mocked(useEventStream).mockReturnValue({ status, freshAt })
}

function mockAlarms(state: Partial<ReturnType<typeof useAlarms>>) {
  vi.mocked(useAlarms).mockReturnValue({ isPending: true, ...state } as ReturnType<typeof useAlarms>)
}

function mockPicture(state: Partial<ReturnType<typeof usePicture>>) {
  vi.mocked(usePicture).mockReturnValue({ isPending: true, ...state } as ReturnType<typeof usePicture>)
}

describe("OperatorScreen", () => {
  beforeEach(() => {
    mockSite({ isPending: true })
    mockStream("connecting")
    mockPicture({})
    mockAlarms({})
    vi.mocked(useSnapshot).mockReturnValue({ data: undefined, isPlaceholderData: false, isError: false } as ReturnType<
      typeof useSnapshot
    >)
    localStorage.clear()
  })

  // Live at 700 s with two objects, unless given; the snapshot read answers with `saved` for any T.
  function liveScreen(saved: Picture | undefined, alarms: Alarm[] = [], livePicture: Picture = frame(s(700), [drone, other])) {
    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    mockPicture({ isPending: false, data: livePicture })
    mockAlarms({ isPending: false, data: alarms })
    vi.mocked(useSnapshot).mockImplementation(
      (atMs) => ({ data: atMs === null ? undefined : saved, isPlaceholderData: false, isError: false }) as ReturnType<typeof useSnapshot>,
    )
    return render(<OperatorScreen />)
  }
  // The timeline sends T, as the real bar does once the thumb rests or is released.
  const review = (atMs: number) => {
    timeline.atMs = atMs
    fireEvent.click(screen.getByRole("button", { name: "review" }))
  }

  it("draws the saved picture in review, and the live one again after Back to live", () => {
    liveScreen(frame(s(140), [drone]))
    expect(screen.getByTestId("site-map")).toHaveTextContent("2 objects")
    review(s(140))
    expect(useSnapshot).toHaveBeenLastCalledWith(s(140))
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 objects")
    expect(screen.getByRole("status")).toHaveTextContent("Review · picture from 02:52:20 GMT+2 · 9 min 20 s ago")
    fireEvent.click(screen.getByRole("button", { name: messages.review.backToLive }))
    expect(useSnapshot).toHaveBeenLastCalledWith(null)
    expect(screen.getByTestId("site-map")).toHaveTextContent("2 objects")
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })
  it("never draws the live picture while a review frame loads", () => {
    liveScreen(undefined)
    review(s(140))
    expect(screen.getByTestId("site-map")).toHaveTextContent("0 objects")
  })
  it("keeps the alarm list live in review", () => {
    liveScreen(frame(s(140), [drone]), [{ ...first, closed_at_ms: null, close_reason: null }])
    const row = "since 02:52:11 GMT+2 · 9 min 29 s" // to the live clock, 700 s in
    expect(screen.getByText(row)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: messages.alarms.title })).toBeInTheDocument()
    review(s(140))
    expect(screen.getByText(row)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: messages.alarms.titleLive })).toBeInTheDocument()
  })
  it("marks objects as of the picture on screen", () => {
    liveScreen(frame(s(140), [drone]), [first]) // T is 160 s, in a feed gap: the picture is from 140 s
    expect(screen.getByTestId("site-map")).toHaveTextContent("0 alarmed") // live: the alarm is closed
    review(s(160))
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 alarmed") // open at 140 s, closed by 160 s
  })
  it("shows the connection banner in review", () => {
    const { rerender } = liveScreen(frame(s(140), [drone]))
    review(s(140))
    mockStream("reconnecting")
    rerender(<OperatorScreen />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.reconnecting)
    expect(screen.getByRole("status")).toBeInTheDocument() // still in review
  })
  describe("sensor states", () => {
    it("shows no sensor block while every sensor is ok", () => {
      liveScreen(undefined, [], sensing(s(1151), [{ ...silent, state: "ok" }]))
      expect(block()).not.toBeInTheDocument()
      expect(screen.getByTestId("map-sensors")).toBeEmptyDOMElement()
    })

    it("names the sensors that are silent or booting, oldest first, and marks them on the map", () => {
      liveScreen(undefined, [], sensing(s(1151), [booting, silent]))
      expect(screen.getByRole("heading", { name: messages.sensors.title })).toBeInTheDocument()
      expect(screen.getByText("since 02:08:30 GMT+1 · 40 s")).toBeInTheDocument() // to the live clock
      expect(screen.getByText("tower-e · silent").compareDocumentPosition(screen.getByText("rf-2 · booting"))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      )
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("rf-2 booting, tower-e silent")
    })

    it("clears the block when the sensor is ok again", () => {
      const { rerender } = liveScreen(undefined, [], sensing(s(1151), [silent]))
      mockPicture({ isPending: false, data: sensing(s(1156), [{ sensor: "tower-e", state: "ok", since_ms: s(1156) }]) })
      rerender(<OperatorScreen />)
      expect(block()).not.toBeInTheDocument()
    })

    it.each([
      ["reconnecting", () => mockStream("reconnecting"), messages.connection.reconnecting],
      [
        "the picture is stale",
        // 7.5 s: the hook's "now" was taken at mount, a few ms before this line, and the text rounds down
        () => vi.mocked(useEventStream).mockReturnValue({ status: "live", freshAt: Date.now() - 7_500 }),
        messages.connection.stale(7),
      ],
    ])("shows the connection banner in place of the block when %s", (_name, breakIt, text) => {
      const { rerender } = liveScreen(undefined, [], sensing(s(1151), [silent]))
      breakIt()
      rerender(<OperatorScreen />)
      expect(screen.getByRole("alert")).toHaveTextContent(text)
      expect(block()).not.toBeInTheDocument()
    })

    it("in review draws the markers as of T and keeps the block on the live state", () => {
      liveScreen(sensing(s(1100), [{ sensor: "tower-e", state: "ok", since_ms: T0 }]), [], sensing(s(1151), [silent]))
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("tower-e silent") // live
      review(s(1100))
      expect(screen.getByTestId("map-sensors")).toBeEmptyDOMElement() // ok at 1100 s
      expect(screen.getByText("tower-e · silent")).toBeInTheDocument()
      expect(screen.getByRole("heading", { name: messages.sensors.titleLive })).toBeInTheDocument()
    })

    it("in review draws a sensor that was silent at T as silent", () => {
      liveScreen(sensing(s(1130), [silent]), [], sensing(s(1160), [{ sensor: "tower-e", state: "ok", since_ms: s(1156) }]))
      review(s(1130))
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("tower-e silent")
      expect(block()).not.toBeInTheDocument() // live: ok again
    })

    it("never draws the live sensor states while a review frame loads", () => {
      liveScreen(undefined, [], sensing(s(1151), [silent]))
      review(s(1130))
      expect(screen.getByTestId("map-sensors")).toBeEmptyDOMElement()
    })
  })

  it("can go back to live when the timeline has lost its range", () => {
    const { rerender } = liveScreen(frame(s(140), [drone]))
    review(s(140))
    mockPicture({ isPending: false, data: { at_ms: null, oldest_at_ms: null, objects: [], sensors: [] } }) // the backend restarted
    rerender(<OperatorScreen />)
    expect(screen.getByRole("status")).toBeInTheDocument() // nothing threw; still in review
    fireEvent.click(screen.getByRole("button", { name: messages.review.backToLive }))
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  describe("connection label", () => {
    it("says connecting until the stream opens", () => {
      render(<OperatorScreen />)
      expect(screen.getByText(messages.status.connecting)).toBeInTheDocument()
    })

    it("says connected, and beats, while the stream is open", () => {
      mockSite({ isSuccess: true, data: site })
      mockStream("live", 1)
      const { container } = render(<OperatorScreen />)
      expect(screen.getByText(messages.status.connected)).toBeInTheDocument()
      expect(container.querySelector("[data-beat]")).toBeInTheDocument()
    })

    it("follows the stream when it drops and comes back, with no reload", () => {
      mockSite({ isSuccess: true, data: site })
      mockStream("live")
      const { rerender } = render(<OperatorScreen />)
      mockStream("reconnecting")
      rerender(<OperatorScreen />)
      expect(screen.getByText(messages.status.unreachable)).toBeInTheDocument()
      mockStream("live")
      rerender(<OperatorScreen />)
      expect(screen.getByText(messages.status.connected)).toBeInTheDocument()
    })

    it("says unreachable while the site read is failing, before the stream is tried", () => {
      mockSite({ isPending: true, failureCount: 1 })
      render(<OperatorScreen />)
      expect(screen.getByText(messages.status.unreachable)).toBeInTheDocument()
    })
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
    mockPicture({ isPending: false, data: picture(0, [drone]) })
    mockAlarms({ isPending: false, data: [openAlarm] })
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

  it("shows the connection banner over the map while the site read is failing", () => {
    mockSite({ isPending: true, failureCount: 1 })
    render(<OperatorScreen />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.unreachable)
  })

  it("says the map is unavailable when the site fails to load", () => {
    mockSite({ isError: true, failureCount: 1 }) // a 4xx: not retried
    render(<OperatorScreen />)
    expect(screen.getByText(messages.map.unavailable)).toBeInTheDocument()
    expect(screen.queryByTestId("site-map")).not.toBeInTheDocument()
    // No banner: it would promise a map that no retry will load.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})
