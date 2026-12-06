import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { applyEvent, useEventStream } from "./events"
import { type Picture, type PictureObject, pictureKeys } from "./picture"

const drone: PictureObject = {
  id: "rf-1:RF-1-1:1000",
  object_class: "drone",
  lat: 48.31,
  lon: 11.91,
  sensors: ["rf-1"],
  last_seen_ms: 1000,
}

describe("applyEvent: tracks", () => {
  it("replaces the live picture's clock and objects", () => {
    const client = new QueryClient()
    client.setQueryData<Picture>(pictureKeys.live, { at_ms: 1000, objects: [drone] })
    const moved = { ...drone, lat: 48.32, last_seen_ms: 2000 }

    applyEvent(client, { type: "tracks", data: { at_ms: 2000, objects: [moved] } })

    expect(client.getQueryData(pictureKeys.live)).toEqual({ at_ms: 2000, objects: [moved] })
  })

  it("leaves the cache empty until the snapshot has loaded", () => {
    const client = new QueryClient()
    applyEvent(client, { type: "tracks", data: { at_ms: 2000, objects: [drone] } })
    expect(client.getQueryData(pictureKeys.live)).toBeUndefined()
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

  it("re-reads the snapshot on every open and writes tracks into the cache", () => {
    client.setQueryData<Picture>(pictureKeys.live, { at_ms: 1000, objects: [] })
    const invalidate = vi.spyOn(client, "invalidateQueries")
    const { result } = renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [source] = FakeEventSource.instances
    expect(source.url).toBe("/api/events")

    act(() => source.onopen?.())
    expect(result.current.status).toBe("live")
    expect(invalidate).toHaveBeenCalledWith({ queryKey: pictureKeys.live })

    act(() => source.emit("tracks", { at_ms: 2000, objects: [drone] }))
    expect(client.getQueryData(pictureKeys.live)).toEqual({ at_ms: 2000, objects: [drone] })

    act(() => source.onerror?.()) // a network error: EventSource retries by itself
    expect(result.current.status).toBe("reconnecting")
    act(() => source.onopen?.())
    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  it("marks the picture fresh only when its clock moves", () => {
    vi.useFakeTimers({ now: 10_000 })
    const { result } = renderHook(() => useEventStream({ enabled: true }), { wrapper })
    const [source] = FakeEventSource.instances
    act(() => source.onopen?.())
    expect(result.current.freshAt).toBe(10_000)

    vi.setSystemTime(11_000)
    act(() => source.emit("tracks", { at_ms: 2000, objects: [] }))
    expect(result.current.freshAt).toBe(11_000)

    vi.setSystemTime(12_000)
    act(() => source.emit("tracks", { at_ms: 2000, objects: [] })) // connected, but the clock stood still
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
