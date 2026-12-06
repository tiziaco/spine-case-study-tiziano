import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { messages } from "@/lib/messages"
import { ApiError } from "./fetcher"
import { toastForError } from "./query-provider"

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }))

beforeEach(() => vi.mocked(toast.error).mockClear())

describe("toastForError", () => {
  it.each([
    [404, messages.errors.notFound],
    [422, messages.errors.validation],
    [503, messages.errors.unavailable],
    [500, messages.errors.generic],
  ])("maps status %i to our own copy", (status, copy) => {
    toastForError(new ApiError(status, { message: "server words" }))
    expect(toast.error).toHaveBeenCalledWith(copy)
  })

  it("gives an unknown alarm its own copy, before the status", () => {
    toastForError(new ApiError(404, { error: "ALARM_NOT_FOUND", message: "server words" }))
    expect(toast.error).toHaveBeenCalledWith(messages.errors.alarmNotFound)
  })

  it("uses the generic copy for non-API errors", () => {
    toastForError(new TypeError("Failed to fetch"))
    expect(toast.error).toHaveBeenCalledWith(messages.errors.generic)
  })
})
