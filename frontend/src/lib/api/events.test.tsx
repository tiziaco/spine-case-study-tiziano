import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { type Ack, type Alarm, alarmKeys } from "./alarms"
import { applyEvent, useEventStream } from "./events"
import { type Picture, type PictureObject, pictureKeys } from "./picture"

const drone: PictureObject = {
  id: "a3f9c2e1-1",
  object_class: "drone",
  lat: 48.31,
  lon: 11.91,
  sensors: ["rf-1"],
  fresh_sensors: ["rf-1"],
  last_seen_ms: 1000,
}

const open: Alarm = {
  id: "a3f9c2e1-a1",
  zone_id: "restricted-core",
  object_id: drone.id,
  object_class: "drone",
  opened_at_ms: 1000,
  last_seen_at_ms: 1000,
  closed_at_ms: null,
  close_reason: null,
  sensors: ["rf-1"],
  lat: 48.31,
  lon: 11.91,
  ack: null,
}
const picture = (at_ms: number | null, objects: PictureObject[]): Picture => ({
  at_ms,
  oldest_at_ms: null,
  objects,
  sensors: [],
})
const ack: Ack = { operator: "Tiziano", acked_at: "2026-10-25T00:53:02Z", acked_at_ms: 5000 }

describe("applyEvent: tracks", () => {
  it("replaces the live picture's clock and objects", () => {
    const client = new QueryClient()
    client.setQueryData<Picture>(pictureKeys.live, picture(1000, [drone]))
    const moved = { ...drone, lat: 48.32, last_seen_ms: 2000 }

    applyEvent(client, { type: "tracks", data: picture(2000, [moved]) })

    expect(client.getQueryData(pictureKeys.live)).toEqual(picture(2000, [moved]))
  })

  it("leaves the cache empty until the snapshot has loaded", () => {
    const client = new QueryClient()
    applyEvent(client, { type: "tracks", data: picture(2000, [drone]) })
    expect(client.getQueryData(pictureKeys.live)).toBeUndefined()
  })
  it("keeps the sensors array while no state changes, so the markers do not re-render", () => {
    const client = new QueryClient()
    client.setQueryData<Picture>(pictureKeys.live, picture(1000, []))
    const sensing = (at_ms: number): Picture => ({
      ...picture(at_ms, []),
      sensors: [{ sensor: "tower-e", state: "silent", since_ms: 500 }], // a new array each time, deep-equal
    })
    applyEvent(client, { type: "tracks", data: sensing(2000) })
    const first = client.getQueryData<Picture>(pictureKeys.live)?.sensors
    applyEvent(client, { type: "tracks", data: sensing(3000) })
    const second = client.getQueryData<Picture>(pictureKeys.live)
    expect([second?.at_ms, second?.sensors]).toEqual([3000, first])
    expect(second?.sensors).toBe(first)
  })
})

describe("applyEvent: alarm", () => {
  it("writes the alarm into the list", () => {
    const client = new QueryClient()
    client.setQueryData<Alarm[]>(alarmKeys.list, [open])
    applyEvent(client, { type: "alarm", data: { ...open, ack } })
    expect(client.getQueryData<Alarm[]>(alarmKeys.list)?.[0].ack).toEqual(ack)
  })
  it("leaves the cache empty until the list has loaded", () => {
    const client = new QueryClient()
    applyEvent(client, { type: "alarm", data: open })
    expect(client.getQueryData(alarmKeys.list)).toBeUndefined()
  })
})

// Just enough of EventSource for the hook: handlers, listeners, readyState, close().
class FakeEventSource {
  static readonly CLOSED = 2
  static instances: FakeEventSource[] = []
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  readyState = 0
  closed = false
  private listeners = new Map<string, (e: MessageEvent<string>) => void>()

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this)
  }
  addEventListener(type: string, listener: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, listener)
  }
  close() {
    this.closed = true
  }
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.(new MessageEvent(type, { data: JSON.stringify(data) }))
  }
}

describe("useEventStream", () => {
  let client: QueryClient
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

  beforeEach(() => {
    client = new QueryClient()
    FakeEventSource.instances = []
    vi.stubGlobal("EventSource", FakeEventSource)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("does not open the stream until enabled", () => {
    const { result } = renderHook(() => useEventStream({ enabled: false }), { wrapper })
    expect(FakeEventSource.instances).toHaveLength(0)
    expect(result.current.status).toBe("connecting")
  })

  it("re-reads the snapshot and the alarms on every open, and writes events into the cache", () => {
    client.setQueryData<Picture>(pictureKeys.live, picture(1000, []))
    client.setQueryData<Alarm[]>(alarmKeys.list, [])
    const invalidate = vi.spyOn(client, "invalidateQueries")
    const { result } = renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [source] = FakeEventSource.instances
    expect(source.url).toBe("/api/events")

    act(() => source.onopen?.())
    expect(result.current.status).toBe("live")
    expect(invalidate).toHaveBeenCalledWith({ queryKey: pictureKeys.all })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: alarmKeys.all })

    act(() => source.emit("tracks", picture(2000, [drone])))
    expect(client.getQueryData(pictureKeys.live)).toEqual(picture(2000, [drone]))
    act(() => source.emit("alarm", open))
    expect(client.getQueryData(alarmKeys.list)).toEqual([open])

    act(() => source.onerror?.()) // a network error: EventSource retries by itself
    expect(result.current.status).toBe("reconnecting")
    act(() => source.onopen?.())
    expect(invalidate).toHaveBeenCalledTimes(4)
  })

  it("re-reads the saved pictures it holds when the picture clock goes back: the feed started over", () => {
    client.setQueryData<Picture>(pictureKeys.live, picture(1000, []))
    client.setQueryData<Picture>(pictureKeys.at(5000), picture(5000, [drone])) // read in review, kept for good
    const stale = () => client.getQueryState(pictureKeys.at(5000))?.isInvalidated
    renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [source] = FakeEventSource.instances

    act(() => source.emit("tracks", picture(8000, [])))
    act(() => source.emit("tracks", picture(9000, [])))
    expect(stale()).toBe(false) // the clock moving on changes no saved picture

    act(() => source.emit("tracks", picture(1000, []))) // the same seconds again, from another run
    expect(stale()).toBe(true)
    expect(client.getQueryState(pictureKeys.live)?.isInvalidated).toBe(false) // the event itself is the live one
  })

  it("re-reads the saved pictures it holds on every open: the backend may have restarted", () => {
    client.setQueryData<Picture>(pictureKeys.at(5000), picture(5000, [drone]))
    renderHook(() => useEventStream({ enabled: true }), { wrapper })
    act(() => FakeEventSource.instances[0].onopen?.())
    expect(client.getQueryState(pictureKeys.at(5000))?.isInvalidated).toBe(true)
  })

  it("marks the picture fresh only when its clock moves", () => {
    vi.useFakeTimers({ now: 10_000 })
    const { result } = renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [source] = FakeEventSource.instances
    act(() => source.onopen?.())
    expect(result.current.freshAt).toBe(10_000)

    vi.setSystemTime(11_000)
    act(() => source.emit("tracks", picture(2000, [])))
    expect(result.current.freshAt).toBe(11_000)

    vi.setSystemTime(12_000)
    act(() => source.emit("tracks", picture(2000, []))) // connected, but the clock stood still
    expect(result.current.freshAt).toBe(11_000)
  })

  it("opens a new stream after the server closes it for good", () => {
    vi.useFakeTimers()
    renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [first] = FakeEventSource.instances
    first.readyState = FakeEventSource.CLOSED
    act(() => first.onerror?.())
    expect(first.closed).toBe(true)

    act(() => vi.advanceTimersByTime(3_000))
    expect(FakeEventSource.instances).toHaveLength(2)
  })

  it("closes the stream on unmount", () => {
    const { unmount } = renderHook(() => useEventStream({ enabled: true }), { wrapper })
    unmount()
    expect(FakeEventSource.instances[0].closed).toBe(true)
  })
})
