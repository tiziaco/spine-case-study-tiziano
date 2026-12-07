import { fireEvent } from "@testing-library/react"
import { vi } from "vitest"

// Focus as from the keyboard. jsdom never matches :focus-visible; a browser does for keyboard focus, and not for the
// focus a mouse click leaves on a button (useHighlightWhileActive takes only the first).
export function keyboardFocus(element: Element) {
  vi.spyOn(element, "matches").mockImplementation(
    (selector) => selector === ":focus-visible" || Element.prototype.matches.call(element, selector),
  )
  fireEvent.focus(element)
}
