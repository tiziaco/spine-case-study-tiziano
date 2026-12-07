import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { OPERATOR } from "@/lib/operator"

import { TopBar } from "./top-bar"

const bar = () => render(<TopBar clock={<span>clock</span>} connection={<span>conn</span>} sensors={<span>sens</span>} />)

it("puts the theme menu just before the user, and the user last", () => {
  bar()
  const theme = screen.getByRole("button", { name: /theme/i })
  const user = screen.getByText(OPERATOR)
  expect(theme.compareDocumentPosition(user)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByRole("banner").lastElementChild).toContainElement(user)
})

it("shows the title, the three pills in order, and the user's initials", () => {
  bar()
  expect(screen.getByRole("heading", { name: "Site picture" })).toBeInTheDocument()
  const [clock, conn, sens] = ["clock", "conn", "sens"].map((t) => screen.getByText(t))
  expect(clock.compareDocumentPosition(conn)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(conn.compareDocumentPosition(sens)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByText("AR")).toBeInTheDocument()
})
