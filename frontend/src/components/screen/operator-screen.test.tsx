import { fireEvent, render, screen, within } from "@testing-library/react"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { type Alarm, useAlarms } from "@/lib/api/alarms"
import { useEventStream } from "@/lib/api/events"
import { type Picture, type PictureObject, type SensorHealth, usePicture, useSnapshot } from "@/lib/api/picture"
import { type Site, useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { OPERATOR } from "@/lib/operator"

import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/events")
vi.mock("@/lib/api/site")
// The pure functions stay real: the screen derives the map's highlight and the timeline's range with them.
vi.mock("@/lib/api/picture", async (original) => ({
  ...(await original<typeof import("@/lib/api/picture")>()),
  usePicture: vi.fn(),
  useSnapshot: vi.fn(),
}))
const ackMutate = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api/alarms", async (original) => ({
  ...(await original<typeof import("@/lib/api/alarms")>()),
  useAlarms: vi.fn(),
  useAcknowledgeAlarm: () => ({ mutate: ackMutate, isPending: false }),
}))
// The Base UI slider hides its thumb until it can measure the layout, and jsdom has none: no element has the role
// "slider". The timeline bar has its own tests; here a button stands in for it and sends the T a test sets (null: a
// thumb released at the right end), and a Live button sends null, as the real one does.
const timeline = vi.hoisted(() => ({ atMs: 0 as number | null }))
vi.mock("@/components/timeline/timeline-bar", () => ({
  TimelineBar: ({ onReview }: { onReview: (atMs: number | null) => void }) => (
    <>
      <button type="button" onClick={() => onReview(timeline.atMs)}>
        review
      </button>
      <button type="button" onClick={() => onReview(null)}>
        {messages.timeline.live}
      </button>
    </>
  ),
}))
// The real map, in jsdom's SVG: the sensor lines and rings are read from the paths Leaflet draws. Around it, the
// props the other tests read.
vi.mock("@/components/map/site-map", async (original) => {
  const { SiteMap: RealSiteMap } = await original<typeof import("@/components/map/site-map")>()
  return {
    SiteMap: (props: ComponentProps<typeof RealSiteMap>) => (
      <div data-testid="site-map">
        {props.site.timezone} · {props.objects.length} objects · {props.alarmed.size} alarmed
        <span data-testid="map-highlight">{props.focusedAlarmId ?? ""}</span>
        <span data-testid="map-focus">{props.focus ? `${props.focus.lat},${props.focus.lon}` : ""}</span>
        <span data-testid="map-sensors">
          {props.sensorStates
            .filter((x) => x.state !== "ok")
            .map((x) => `${x.sensor} ${x.state}`)
            .join(", ")}
        </span>
        <RealSiteMap {...props} />
      </div>
    ),
  }
})

const site: Site = {
  timezone: "Europe/Berlin",
  zones: [],
  sensors: [
    { id: "rf-1", kind: "rf", name: "RF 1", lat: 48.305, lon: 11.905 },
    { id: "rf-2", kind: "rf", name: "RF 2", lat: 48.31, lon: 11.91 },
    { id: "tower-e", kind: "camera", name: "Tower E", lat: 48.3116, lon: 11.9242 },
  ],
}
const picture = (at_ms: number | null, objects: PictureObject[]): Picture => ({
  at_ms,
  oldest_at_ms: null,
  objects,
  sensors: [],
})
const T0 = 1_792_889_400_000
const s = (seconds: number) => T0 + seconds * 1000
const drone: PictureObject = { id: "a3f9c2e1-1", object_class: "drone", lat: 0, lon: 0, sensors: ["rf-1"], fresh_sensors: ["rf-1"], last_seen_ms: 0 }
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
const pill = () => screen.getByRole("button", { name: /^Sensors/ })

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
    // jsdom lays nothing out: the map's container needs a size, or Leaflet's scale bar reads NaN.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600)
    mockSite({ isPending: true })
    mockStream("connecting")
    mockPicture({})
    mockAlarms({})
    vi.mocked(useSnapshot).mockReturnValue({ data: undefined, isPlaceholderData: false, isError: false } as ReturnType<
      typeof useSnapshot
    >)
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
  // The timeline sends T, as the real bar does once the thumb rests or is released; null at the right end.
  const review = (atMs: number | null) => {
    timeline.atMs = atMs
    fireEvent.click(screen.getByRole("button", { name: "review" }))
  }
  const replayButton = (label: number) => screen.getByRole("button", { name: messages.alarms.replayAlarm(label) })
  const pressedReplays = () => screen.queryAllByRole("button", { pressed: true })
  const ringed = () => document.querySelectorAll('[data-highlighted="true"]')

  describe("replay", () => {
    // The recording's second alarm, on the other object, 200 s later.
    const second: Alarm = { ...first, id: "a3f9c2e1-a2", object_id: other.id, opened_at_ms: s(331), closed_at_ms: s(353) }

    it("replays the Next up alarm from 3 s before it opened", () => {
      liveScreen(frame(s(128), [drone]), [first])
      fireEvent.click(replayButton(1))
      expect(useSnapshot).toHaveBeenLastCalledWith(s(128))
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(1))
      expect(replayButton(1)).toHaveAttribute("aria-pressed", "true")
      expect(screen.getByRole("banner")).toHaveTextContent(messages.mode.review)
      expect(screen.getByRole("article")).toHaveAttribute("data-highlighted", "true") // the ring follows the replay
      fireEvent.click(screen.getByRole("button", { name: messages.alarms.acknowledge }))
      expect(ackMutate).toHaveBeenLastCalledWith({ alarmId: first.id, operator: OPERATOR }, expect.anything())
    })

    it("forgets the replayed alarm on Back to live, the Live button and a thumb released at the right end", () => {
      liveScreen(frame(s(128), [drone]), [first])
      const leaves = [
        () => fireEvent.click(screen.getByRole("button", { name: messages.review.backToLive })),
        () => fireEvent.click(screen.getByRole("button", { name: messages.timeline.live })),
        () => review(null),
      ]
      for (const leave of leaves) {
        fireEvent.click(replayButton(1))
        expect(pressedReplays()).toHaveLength(1)
        leave()
        expect(screen.queryByRole("status")).not.toBeInTheDocument() // live
        expect(pressedReplays()).toHaveLength(0)
        expect(ringed()).toHaveLength(0)
      }
    })

    it("keeps the replayed alarm while the thumb moves", () => {
      liveScreen(frame(s(300), [drone]), [first])
      fireEvent.click(replayButton(1))
      review(s(300))
      expect(useSnapshot).toHaveBeenLastCalledWith(s(300))
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(1))
      expect(replayButton(1)).toHaveAttribute("aria-pressed", "true")
    })

    // Clicking a pin: from live it replays the alarm; in review it selects it at the same T.
    const pin = (label: number) => [...document.querySelectorAll<HTMLElement>(".alarm-pin")].find((el) => el.textContent === String(label))!

    it("replays an alarm from a click on its pin in live", () => {
      liveScreen(frame(s(128), [drone]), [{ ...first, closed_at_ms: null, close_reason: null }], frame(s(140), [drone]))
      fireEvent.click(pin(1))
      expect(useSnapshot).toHaveBeenLastCalledWith(s(128))
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(1))
    })

    it("selects another alarm from a click on its pin in review, without moving T", () => {
      const overlapping: Alarm = { ...second, opened_at_ms: s(135), closed_at_ms: s(150) }
      liveScreen(frame(s(140), [drone, other]), [first, overlapping])
      fireEvent.click(replayButton(1))
      review(s(140))
      fireEvent.click(pin(2))
      expect(useSnapshot).toHaveBeenLastCalledWith(s(140))
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(2))
      expect(pressedReplays()).toEqual([replayButton(2)])
    })

    it("selects an alarm from Enter on its pin, which the keyboard can reach", () => {
      liveScreen(frame(s(128), [drone]), [{ ...first, closed_at_ms: null, close_reason: null }], frame(s(140), [drone]))
      expect(pin(1)).toHaveAttribute("tabindex", "0")
      fireEvent.keyPress(pin(1), { key: "Enter", code: "Enter", charCode: 13 })
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(1))
    })

    it("replays another alarm while reviewing: jumps to its start and selects it", () => {
      liveScreen(frame(s(128), [drone, other]), [first, second])
      review(s(500)) // in review by dragging
      fireEvent.click(replayButton(1))
      fireEvent.click(replayButton(2))
      expect(useSnapshot).toHaveBeenLastCalledWith(s(328))
      expect(screen.getByRole("status")).toHaveTextContent(messages.review.replaying(2))
      expect(pressedReplays()).toEqual([replayButton(2)])
      const rows = screen.getAllByRole("listitem")
      expect(rows.filter((row) => row.dataset.highlighted === "true").map((row) => row.dataset.alarm)).toEqual([second.id])
    })
  })

  // Lines from the sensors detecting the replayed alarm's object, in the picture on screen, and rings on them. Only a
  // Replay selects an alarm for the map: hovering one rings its card and leaves the map alone.
  describe("sensor lines", () => {
    const second: Alarm = { ...first, id: "a3f9c2e1-a2", object_id: other.id, opened_at_ms: s(331), closed_at_ms: s(353) }
    const seenBy = (object: PictureObject, ...fresh: string[]): PictureObject => ({ ...object, fresh_sensors: fresh })
    const lines = () => document.querySelectorAll("path.map-sensor-line")
    const rings = () => document.querySelectorAll("path.map-sensor--highlighted")

    it("draws lines to the replayed alarm's object from the sensors detecting it", () => {
      liveScreen(frame(s(128), [seenBy(drone, "rf-1", "tower-e"), seenBy(other, "rf-2")]), [first])
      fireEvent.click(replayButton(1))
      expect(lines()).toHaveLength(2)
      expect(rings()).toHaveLength(2)
    })

    it("draws no lines in live, even with an alarm hovered", () => {
      liveScreen(undefined, [openAlarm], frame(s(700), [seenBy(drone, "rf-1", "tower-e")]))
      fireEvent.mouseEnter(screen.getByRole("article"))
      expect(screen.getByRole("article")).toHaveAttribute("data-highlighted", "true") // the card is ringed
      expect(lines()).toHaveLength(0)
      expect(rings()).toHaveLength(0)
    })

    it("draws no lines in review by dragging, even with an alarm hovered", () => {
      liveScreen(frame(s(128), [seenBy(drone, "rf-1")]), [first])
      review(s(128))
      fireEvent.mouseEnter(screen.getByRole("article"))
      expect(lines()).toHaveLength(0)
    })

    it("keeps the replayed alarm's lines while another alarm is hovered, which only rings its row", () => {
      liveScreen(frame(s(128), [seenBy(drone, "rf-1"), seenBy(other, "rf-2", "tower-e")]), [first, second])
      fireEvent.click(replayButton(1))
      const row = screen.getAllByRole("listitem").find((item) => item.dataset.alarm === second.id)!
      fireEvent.mouseEnter(row)
      expect(row).toHaveAttribute("data-highlighted", "true")
      expect(screen.getByTestId("map-highlight")).toHaveTextContent(first.id)
      expect(lines()).toHaveLength(1)
      expect(rings()).toHaveLength(1)
      fireEvent.mouseLeave(row)
      expect(lines()).toHaveLength(1)
    })

    it("keeps the replayed alarm's lines while a sensor is hovered in the popover", async () => {
      const live = { ...frame(s(700), []), sensors: [silent, { sensor: "rf-1", state: "ok" as const, since_ms: T0 }] }
      liveScreen(frame(s(128), [seenBy(drone, "rf-1")]), [first], live)
      fireEvent.click(replayButton(1))
      fireEvent.click(pill())
      const rows = await screen.findAllByRole("listitem")
      const sensorRow = (id: string) => rows.find((row) => row.dataset.sensor === id)!
      fireEvent.mouseEnter(sensorRow("tower-e"))
      expect(lines()).toHaveLength(1)
      expect(rings()).toHaveLength(2) // rf-1 for its line, tower-e for the hover
      fireEvent.mouseLeave(sensorRow("tower-e"))
      fireEvent.mouseEnter(sensorRow("rf-1"))
      expect(rings()).toHaveLength(1) // once, though both point at it
    })

    it("draws no lines when the replayed alarm's object is not in the picture at T", () => {
      liveScreen(frame(s(128), [seenBy(other, "rf-1")]), [first], frame(s(700), [seenBy(drone, "rf-1")]))
      fireEvent.click(replayButton(1))
      expect(lines()).toHaveLength(0)
      expect(rings()).toHaveLength(0)
    })

    it("draws the lines from the picture at T, not the live one", () => {
      liveScreen(frame(s(128), [seenBy(drone, "rf-1")]), [first], frame(s(700), [seenBy(drone, "rf-1", "rf-2", "tower-e")]))
      fireEvent.click(replayButton(1))
      expect(lines()).toHaveLength(1)
    })
  })

  it("draws the saved picture in review, and the live one again after Back to live", () => {
    liveScreen(frame(s(140), [drone]))
    expect(screen.getByTestId("site-map")).toHaveTextContent("2 objects")
    review(s(140))
    expect(useSnapshot).toHaveBeenLastCalledWith(s(140))
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 objects")
    expect(screen.getByRole("status")).toHaveTextContent("Picture from 02:52:20 GMT+2 · 9 min 20 s ago")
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
    const duration = "9 min 29 s" // to the live clock, 700 s in
    expect(screen.getByRole("article")).toHaveTextContent(duration)
    review(s(140))
    expect(screen.getByRole("article")).toHaveTextContent(duration)
  })
  it("marks objects as of the picture on screen", () => {
    // Acknowledged at 150 s: an object that left its zone stays marked only until then.
    const acked = { ...first, ack: { operator: "Tiziano", acked_at: "2026-10-25T00:52:30Z", acked_at_ms: s(150) } }
    liveScreen(frame(s(140), [drone]), [acked]) // T is 160 s, in a feed gap: the picture is from 140 s
    expect(screen.getByTestId("site-map")).toHaveTextContent("0 alarmed") // live: closed and acknowledged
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
    it("says 1 of 1 ok while every sensor is ok", () => {
      liveScreen(undefined, [], sensing(s(1151), [{ ...silent, state: "ok" }]))
      expect(pill()).toHaveTextContent(messages.sensors.pill(1, 1))
      expect(pill()).not.toHaveClass("text-caution")
      expect(screen.getByTestId("map-sensors")).toBeEmptyDOMElement()
    })

    it("lists the sensors that are silent or booting, oldest first, and marks them on the map", async () => {
      liveScreen(undefined, [], sensing(s(1151), [booting, silent]))
      expect(pill()).toHaveTextContent(messages.sensors.pill(0, 2))
      expect(pill()).toHaveClass("text-caution")
      fireEvent.click(pill())
      const rows = within(await screen.findByRole("list")).getAllByRole("listitem")
      expect(rows.map((row) => row.dataset.sensor)).toEqual(["tower-e", "rf-2"])
      expect(rows[0]).toHaveTextContent("since 02:08:30 GMT+1 · 40 s") // to the live clock
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("rf-2 booting, tower-e silent")
    })

    it("turns the pill grey again when the sensor is ok again", () => {
      const { rerender } = liveScreen(undefined, [], sensing(s(1151), [silent]))
      mockPicture({ isPending: false, data: sensing(s(1156), [{ sensor: "tower-e", state: "ok", since_ms: s(1156) }]) })
      rerender(<OperatorScreen />)
      expect(pill()).toHaveTextContent(messages.sensors.pill(1, 1))
      expect(pill()).not.toHaveClass("text-caution")
    })

    it.each([
      ["reconnecting", () => mockStream("reconnecting"), messages.connection.reconnecting],
      [
        "the picture is stale",
        // 7.5 s: the hook's "now" was taken at mount, a few ms before this line, and the text rounds down
        () => vi.mocked(useEventStream).mockReturnValue({ status: "live", freshAt: Date.now() - 7_500 }),
        messages.connection.stale(7),
      ],
    ])("shows the connection banner and greys the pill when %s", (_name, breakIt, text) => {
      const { rerender } = liveScreen(undefined, [], sensing(s(1151), [silent]))
      breakIt()
      rerender(<OperatorScreen />)
      expect(screen.getByRole("alert")).toHaveTextContent(text)
      expect(pill()).not.toHaveClass("text-caution")
    })

    it("in review draws the markers as of T and keeps the pill on the live state", () => {
      liveScreen(sensing(s(1100), [{ sensor: "tower-e", state: "ok", since_ms: T0 }]), [], sensing(s(1151), [silent]))
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("tower-e silent") // live
      review(s(1100))
      expect(screen.getByTestId("map-sensors")).toBeEmptyDOMElement() // ok at 1100 s
      expect(pill()).toHaveTextContent(messages.sensors.pill(0, 1))
      expect(pill()).toHaveClass("text-caution")
    })

    it("in review draws a sensor that was silent at T as silent", () => {
      liveScreen(sensing(s(1130), [silent]), [], sensing(s(1160), [{ sensor: "tower-e", state: "ok", since_ms: s(1156) }]))
      review(s(1130))
      expect(screen.getByTestId("map-sensors")).toHaveTextContent("tower-e silent")
      expect(pill()).not.toHaveClass("text-caution") // live: ok again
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
      mockStream("live", Date.now()) // a fresh picture: an old one would read stale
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

    it("says the feed is stale, in amber, while the stale banner shows", () => {
      liveScreen(undefined)
      vi.mocked(useEventStream).mockReturnValue({ status: "live", freshAt: Date.now() - 7_500 })
      render(<OperatorScreen />)
      expect(screen.getAllByText(messages.status.stale)[0]).toHaveClass("text-caution")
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

  it("shows the oldest unacknowledged alarm as Next up, in the panel left of the map", () => {
    const newer: Alarm = { ...openAlarm, id: "a3f9c2e1-a2", zone_id: "fuel-store", opened_at_ms: 5000 }
    liveScreen(undefined, [newer, openAlarm])
    expect(screen.getByRole("heading", { name: messages.alarms.nextUp })).toBeInTheDocument()
    expect(screen.getByRole("article")).toHaveTextContent("restricted-core")
    expect(screen.getByRole("heading", { name: messages.alarms.waiting(1) })).toBeInTheDocument()
    const panel = screen.getByRole("complementary")
    expect(panel.compareDocumentPosition(screen.getByTestId("site-map"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it("leaves the map alone while a row is hovered", () => {
    liveScreen(undefined, [openAlarm], frame(s(700), [drone]))
    fireEvent.mouseEnter(screen.getByRole("article"))
    expect(screen.getByTestId("map-highlight")).toBeEmptyDOMElement()
  })

  it("flies to the object from Show on map", () => {
    const moved = { ...drone, lat: 48.31, lon: 11.91 }
    liveScreen(undefined, [{ ...openAlarm, lat: 48.2, lon: 11.8 }], frame(s(700), [moved]))
    fireEvent.click(screen.getByRole("button", { name: messages.alarms.showOnMap }))
    expect(screen.getByTestId("map-focus")).toHaveTextContent("48.31,11.91")
  })

  it("flies to the alarm's own position when its object is not in the picture", () => {
    liveScreen(undefined, [{ ...openAlarm, lat: 48.2, lon: 11.8 }], frame(s(700), [other]))
    fireEvent.mouseEnter(screen.getByRole("article"))
    fireEvent.click(screen.getByRole("button", { name: messages.alarms.showOnMap }))
    expect(screen.getByTestId("map-focus")).toHaveTextContent("48.2,11.8")
  })

  it("highlights the object an open alarm points at", () => {
    mockSite({ isSuccess: true, data: site })
    mockStream("live")
    mockPicture({ isPending: false, data: picture(0, [drone]) })
    mockAlarms({ isPending: false, data: [openAlarm] })
    render(<OperatorScreen />)
    expect(screen.getByTestId("site-map")).toHaveTextContent("1 alarmed")
  })

  it("shows who is signed in", () => {
    render(<OperatorScreen />)
    expect(screen.getByText(OPERATOR)).toHaveAttribute("title", messages.operator.signedIn(OPERATOR))
  })

  it("frames the map in blue in review", () => {
    liveScreen(frame(s(140), [drone]))
    expect(screen.queryByTestId("review-frame")).not.toBeInTheDocument()
    review(s(140))
    expect(screen.getByTestId("review-frame")).toHaveClass("border-review")
  })

  it("hatches the map while the connection banner shows", () => {
    const { rerender } = liveScreen(undefined)
    expect(screen.queryByTestId("stale-hatch")).not.toBeInTheDocument()
    mockStream("reconnecting")
    rerender(<OperatorScreen />)
    expect(screen.getByTestId("stale-hatch")).toBeInTheDocument()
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
