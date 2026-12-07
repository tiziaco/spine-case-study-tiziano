import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { highlightedAlarmId, nextHighlight, useHighlightWhileActive } from "./highlight"

const T = 1_792_889_400_000

describe("highlightedAlarmId", () => {
  it("is the hovered alarm, else the replayed one, else none", () => {
    const review = { atMs: T, alarmId: "a1" }
    expect(highlightedAlarmId({ kind: "alarm", id: "a2" }, review)).toBe("a2")
    expect(highlightedAlarmId(null, review)).toBe("a1")
    expect(highlightedAlarmId({ kind: "sensor", id: "rf-1" }, review)).toBe("a1")
    expect(highlightedAlarmId(null, { atMs: T, alarmId: null })).toBeNull()
    expect(highlightedAlarmId(null, null)).toBeNull()
  })
})

describe("nextHighlight", () => {
  const a1 = { kind: "alarm", id: "a1" } as const
  it("takes what is reported active", () => {
    expect(nextHighlight(null, a1, true)).toEqual(a1)
    expect(nextHighlight({ kind: "sensor", id: "rf-1" }, a1, true)).toEqual(a1)
  })
  it("clears on release only while the released one is still the highlight", () => {
    expect(nextHighlight(a1, a1, false)).toBeNull()
    const a2 = { kind: "alarm", id: "a2" } as const
    expect(nextHighlight(a2, a1, false)).toBe(a2) // a1's leave must not clear a2, which took over meanwhile
    const sameIdOtherKind = { kind: "sensor", id: "a1" } as const
    expect(nextHighlight(sameIdOtherKind, a1, false)).toBe(sameIdOtherKind)
  })
})

describe("useHighlightWhileActive", () => {
  // jsdom never matches :focus-visible; the browser does for keyboard focus, not for the focus a click leaves.
  const focusTarget = (keyboard: boolean) => {
    const button = document.createElement("button")
    vi.spyOn(button, "matches").mockImplementation((selector) => selector === ":focus-visible" && keyboard)
    return { target: button }
  }

  it("reports its id while hovered, and releases that same id on leave", () => {
    const report = vi.fn()
    const { result } = renderHook(() => useHighlightWhileActive("a1", report))
    act(() => result.current.onMouseEnter())
    expect(report).toHaveBeenLastCalledWith("a1", true)
    act(() => result.current.onMouseLeave())
    expect(report).toHaveBeenLastCalledWith("a1", false)
  })

  it("takes keyboard focus, not the focus a mouse click leaves on a button", () => {
    const report = vi.fn()
    const { result } = renderHook(() => useHighlightWhileActive("a1", report))
    act(() => result.current.onFocus(focusTarget(false)))
    expect(report).not.toHaveBeenCalled()
    act(() => result.current.onBlur())
    act(() => result.current.onFocus(focusTarget(true)))
    expect(report).toHaveBeenLastCalledWith("a1", true)
    act(() => result.current.onBlur())
    expect(report).toHaveBeenLastCalledWith("a1", false)
  })

  it("releases its id when it goes away while active", () => {
    const report = vi.fn()
    const { result, unmount } = renderHook(() => useHighlightWhileActive("a1", report))
    act(() => result.current.onMouseEnter())
    unmount()
    expect(report).toHaveBeenLastCalledWith("a1", false)
  })
})
