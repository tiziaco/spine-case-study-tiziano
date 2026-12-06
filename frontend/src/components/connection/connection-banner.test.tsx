import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { messages } from "@/lib/messages"
import { ConnectionBanner } from "./connection-banner"

const NOW = 100_000

describe("ConnectionBanner", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }))
  afterEach(() => vi.useRealTimers())

  it("shows nothing while live and fresh", () => {
    render(<ConnectionBanner status="live" freshAt={NOW - 1_000} />)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("shows nothing before the first connection", () => {
    render(<ConnectionBanner status="connecting" freshAt={null} />)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("says the connection is lost while reconnecting", () => {
    render(<ConnectionBanner status="reconnecting" freshAt={NOW} />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.reconnecting)
  })

  it("says the picture is stale when connected but the picture clock stopped", () => {
    render(<ConnectionBanner status="live" freshAt={NOW - 6_000} />)
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.stale(6))
  })

  it("names what stopped: the alarms and the live picture", () => {
    render(<ConnectionBanner status="reconnecting" freshAt={NOW} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Connection lost. Alarms and the live picture are not updating.")
  })

  it("names what may be out of date", () => {
    render(<ConnectionBanner status="live" freshAt={NOW - 6_000} />)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No sensor data for 6 s. Alarms and the live picture may be out of date.",
    )
  })

  it("appears by itself once the picture has been still for too long", () => {
    render(<ConnectionBanner status="live" freshAt={NOW} />)
    act(() => vi.advanceTimersByTime(5_000))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument() // still within the threshold
    act(() => vi.advanceTimersByTime(1_000))
    expect(screen.getByRole("alert")).toHaveTextContent(messages.connection.stale(6))
  })
})
