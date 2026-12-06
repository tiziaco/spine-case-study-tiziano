import { act, render, renderHook, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ConnectionStatus } from "@/lib/api/events"
import { messages } from "@/lib/messages"
import { ConnectionBanner, useConnectionProblem } from "./connection-banner"

const NOW = 100_000

describe("useConnectionProblem", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }))
  afterEach(() => vi.useRealTimers())
  const problem = (status: ConnectionStatus, freshAt: number | null, siteRetrying = false) =>
    renderHook(() => useConnectionProblem(status, freshAt, siteRetrying))

  it("is none while live and fresh", () => {
    expect(problem("live", NOW - 1_000).result.current).toBeNull()
  })

  it("is none before the first connection", () => {
    expect(problem("connecting", null).result.current).toBeNull()
  })

  it("says the server can't be reached while the site read retries, before the stream is tried", () => {
    expect(problem("connecting", null, true).result.current).toBe(messages.connection.unreachable)
  })

  it("says what will happen when the server is back: nothing for the operator to do", () => {
    expect(problem("connecting", null, true).result.current).toBe(
      "Can't reach the server. The map and alarms will load when it's back.",
    )
  })

  it("says the connection is lost while reconnecting", () => {
    expect(problem("reconnecting", NOW).result.current).toBe(messages.connection.reconnecting)
  })

  it("says the picture is stale when connected but the picture clock stopped", () => {
    expect(problem("live", NOW - 6_000).result.current).toBe(messages.connection.stale(6))
  })

  it("names what stopped: the alarms and the live picture", () => {
    expect(problem("reconnecting", NOW).result.current).toBe(
      "Connection lost. Alarms and the live picture are not updating.",
    )
  })

  it("names what may be out of date", () => {
    expect(problem("live", NOW - 6_000).result.current).toBe(
      "No sensor data for 6 s. Alarms and the live picture may be out of date.",
    )
  })

  it("appears by itself once the picture has been still for too long", () => {
    const { result } = problem("live", NOW)
    act(() => vi.advanceTimersByTime(5_000))
    expect(result.current).toBeNull() // still within the threshold
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe(messages.connection.stale(6))
  })
})

describe("ConnectionBanner", () => {
  it("renders nothing without a problem", () => {
    render(<ConnectionBanner problem={null} />)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("shows the problem as an alert", () => {
    render(<ConnectionBanner problem={messages.connection.reconnecting} />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.reconnecting)
  })
})
