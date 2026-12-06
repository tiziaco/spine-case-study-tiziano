import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { messages } from "@/lib/messages"
import { ConnectionPill, connectionState } from "./connection-pill"

describe("connectionState", () => {
  it.each([
    ["connecting", false, "connecting"],
    ["connecting", true, "unreachable"], // the site read failed: the stream has not even been tried
    ["live", false, "connected"],
    ["live", true, "connected"],
    ["reconnecting", false, "unreachable"],
  ] as const)("stream %s, site failed %s: %s", (stream, siteFailed, state) => {
    expect(connectionState(stream, siteFailed)).toBe(state)
  })
})

describe("ConnectionPill", () => {
  it.each([
    ["connecting", messages.status.connecting],
    ["connected", messages.status.connected],
    ["unreachable", messages.status.unreachable],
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

  it("is the shadcn badge, red when unreachable, and lets the ring out past its edge", () => {
    render(<ConnectionPill state="unreachable" beatAt={null} />)
    const pill = screen.getByText(messages.status.unreachable)
    expect(pill).toHaveAttribute("data-slot", "badge")
    expect(pill).toHaveClass("text-destructive", "overflow-visible")
    expect(pill).not.toHaveClass("text-foreground", "overflow-hidden")
  })

  it("does not beat unless connected", () => {
    const { container } = render(<ConnectionPill state="unreachable" beatAt={1} />)
    expect(container.querySelector("[data-beat]")).not.toBeInTheDocument()
  })
})
