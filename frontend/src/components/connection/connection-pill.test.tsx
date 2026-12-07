import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { messages } from "@/lib/messages"
import { ConnectionPill, connectionState } from "./connection-pill"

describe("connectionState", () => {
  it.each([
    ["connecting", false, false, "connecting"],
    ["connecting", true, false, "unreachable"], // the site read failed: the stream has not even been tried
    ["live", false, false, "connected"],
    ["live", true, false, "connected"],
    ["live", false, true, "stale"], // connected, but no new picture: the stale banner shows
    ["reconnecting", false, false, "unreachable"],
    ["reconnecting", false, true, "unreachable"],
  ] as const)("stream %s, site failed %s, stale %s: %s", (stream, siteFailed, stale, state) => {
    expect(connectionState(stream, siteFailed, stale)).toBe(state)
  })
})

describe("ConnectionPill", () => {
  it.each([
    ["connecting", messages.status.connecting],
    ["connected", messages.status.connected],
    ["unreachable", messages.status.unreachable],
    ["stale", messages.status.stale],
  ] as const)("says %s", (state, text) => {
    render(<ConnectionPill state={state} beatAt={null} />)
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it("beats once per picture while connected: a new beat is a new ring", () => {
    const { container, rerender } = render(<ConnectionPill state="connected" beatAt={1} />)
    const first = container.querySelector("[data-beat]")
    expect(first).toBeInTheDocument()
    rerender(<ConnectionPill state="connected" beatAt={1} />)
    expect(container.querySelector("[data-beat]")).toBe(first)
    rerender(<ConnectionPill state="connected" beatAt={2} />)
    expect(container.querySelector("[data-beat]")).not.toBe(first)
  })

  it("is the shadcn badge, amber when unreachable, and lets the ring out past its edge", () => {
    render(<ConnectionPill state="unreachable" beatAt={null} />)
    const pill = screen.getByText(messages.status.unreachable)
    expect(pill).toHaveAttribute("data-slot", "badge")
    expect(pill).toHaveClass("text-caution", "overflow-visible")
    expect(pill).not.toHaveClass("text-foreground", "overflow-hidden", "text-destructive")
  })

  it("says the feed is connected, in grey", () => {
    render(<ConnectionPill state="connected" beatAt={null} />)
    const pill = screen.getByText(messages.status.connected)
    expect(pill).toHaveTextContent("Feed connected")
    expect(pill).toHaveClass("text-fg-muted")
  })

  it("is amber while the feed is stale", () => {
    render(<ConnectionPill state="stale" beatAt={1} />)
    expect(screen.getByText(messages.status.stale)).toHaveClass("text-caution")
  })

  it("does not beat unless connected", () => {
    const { container } = render(<ConnectionPill state="unreachable" beatAt={1} />)
    expect(container.querySelector("[data-beat]")).not.toBeInTheDocument()
  })
})
