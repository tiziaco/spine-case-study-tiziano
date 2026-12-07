import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Alarm } from "./alarms"
import { objectOf, type Picture, type PictureObject, type SensorHealth, sensorRows, timelineRange, useSnapshot } from "./picture"

const T0 = 1_792_889_400_000
const MIN = 60_000
const alarm = (overrides: Partial<Alarm>): Alarm => ({
  id: "a",
  zone_id: "restricted-core",
  object_id: "o",
  object_class: "drone",
  opened_at_ms: T0,
  last_seen_at_ms: T0,
  closed_at_ms: null,
  close_reason: null,
  sensors: [],
  lat: 0,
  lon: 0,
  ack: null,
  ...overrides,
})
const obj = (id: string): PictureObject => ({ id, object_class: "drone", lat: 0, lon: 0, sensors: [], fresh_sensors: [], last_seen_ms: T0 })
const picture = (objects: PictureObject[]): Picture => ({ at_ms: T0, oldest_at_ms: T0, objects, sensors: [] })
const live = (at_ms: number | null, oldest_at_ms: number | null): Picture => ({ at_ms, oldest_at_ms, objects: [], sensors: [] })

describe("timelineRange", () => {
  it.each([
    ["a full window", live(T0 + 20 * MIN, T0 + 5 * MIN + 1000), { fromMs: T0 + 5 * MIN + 1000, toMs: T0 + 20 * MIN }],
    ["after a restart: from the first save", live(T0 + 20 * MIN, T0 + 19 * MIN), { fromMs: T0 + 19 * MIN, toMs: T0 + 20 * MIN }],
    ["after a feed gap: 15 minutes at most", live(T0 + 20 * MIN, T0), { fromMs: T0 + 5 * MIN, toMs: T0 + 20 * MIN }],
    ["one save: no width yet", live(T0, T0), null],
    ["no clock", live(null, T0), null],
    ["nothing saved", live(T0, null), null],
    ["the clock behind the saves (a feed that started over)", live(T0, T0 + MIN), null],
    ["not loaded", undefined, null],
  ])("%s", (_name, picture, range) => {
    expect(timelineRange(picture)).toEqual(range)
  })
})

describe("useSnapshot", () => {
  const saved = live(T0 + 5000, T0)
  let client: QueryClient // one per test, the same across rerenders
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })
  afterEach(() => vi.unstubAllGlobals())
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

  it("reads the saved picture at T, and nothing while live", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(saved)))
    vi.stubGlobal("fetch", fetchMock)
    const { result, rerender } = renderHook(({ atMs }) => useSnapshot(atMs), {
      wrapper,
      initialProps: { atMs: null as number | null },
    })
    expect(fetchMock).not.toHaveBeenCalled()
    rerender({ atMs: T0 + 5000 })
    await waitFor(() => expect(result.current.data).toEqual(saved))
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/snapshot?at=${T0 + 5000}`)
  })
  it("keeps the last frame while the next one loads", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(saved)))
    vi.stubGlobal("fetch", fetchMock)
    const { result, rerender } = renderHook(({ atMs }) => useSnapshot(atMs), { wrapper, initialProps: { atMs: T0 + 5000 } })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    fetchMock.mockImplementation(() => new Promise<Response>(() => {})) // the next read never answers
    rerender({ atMs: T0 + 6000 })
    expect([result.current.data, result.current.isPlaceholderData]).toEqual([saved, true])
  })
})

describe("sensorRows", () => {
  const health = (sensor: string, state: SensorHealth["state"], since_ms: number): SensorHealth => ({ sensor, state, since_ms })
  const withSensors = (sensors: SensorHealth[]): Picture => ({ ...live(T0, T0), sensors })

  it("lists every sensor, problems first (oldest first), then the ok ones by id", () => {
    const p = {
      at_ms: 1,
      oldest_at_ms: 0,
      objects: [],
      sensors: [
        { sensor: "tower-w", state: "ok", since_ms: 0 },
        { sensor: "rf-2", state: "booting", since_ms: 20 },
        { sensor: "tower-e", state: "silent", since_ms: 10 },
        { sensor: "rf-1", state: "ok", since_ms: 0 },
      ],
    } satisfies Picture
    expect(sensorRows(p).map((r) => r.sensor)).toEqual(["tower-e", "rf-2", "rf-1", "tower-w"])
    expect(sensorRows(undefined)).toEqual([])
  })

  it("orders problems that started together by id, and leaves the picture's array alone", () => {
    const sensors = [
      health("tower-n", "ok", T0),
      health("tower-w", "silent", T0 + 5000),
      health("rf-2", "booting", T0 + 9000),
      health("tower-e", "silent", T0 + 5000),
      health("rf-1", "silent", T0 + 1000),
    ]
    const picture = withSensors(sensors)
    expect(sensorRows(picture).map((s) => s.sensor)).toEqual(["rf-1", "tower-e", "tower-w", "rf-2", "tower-n"])
    expect(picture.sensors).toBe(sensors)
    expect(sensors[1].sensor).toBe("tower-w")
  })
})

describe("objectOf", () => {
  it("finds the alarm's object in the picture, or none", () => {
    expect(objectOf(alarm({ object_id: "o1" }), picture([obj("o1"), obj("o2")]))?.id).toBe("o1")
    expect(objectOf(alarm({ object_id: "gone" }), picture([obj("o1")]))).toBeNull()
    expect(objectOf(null, picture([obj("o1")]))).toBeNull()
    expect(objectOf(alarm({ object_id: "o1" }), undefined)).toBeNull()
  })
})
