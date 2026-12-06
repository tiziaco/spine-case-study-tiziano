import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useHealth } from "@/lib/api/health"
import { messages } from "@/lib/messages"
import { OperatorScreen } from "./operator-screen"

vi.mock("@/lib/api/health")

function mockHealth(state: Partial<ReturnType<typeof useHealth>>) {
  vi.mocked(useHealth).mockReturnValue({ isPending: false, isSuccess: false, ...state } as ReturnType<
    typeof useHealth
  >)
}

describe("OperatorScreen", () => {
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
})
