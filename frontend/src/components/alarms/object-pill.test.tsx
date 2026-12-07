import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { messages } from "@/lib/messages"
import { objectGlyph } from "@/lib/object-glyph"

import { ObjectPill } from "./object-pill"

it("names the class with the map's glyph for it", () => {
  render(<ObjectPill objectClass="bird" size="lg" />)
  const pill = screen.getByText(messages.objectClass.bird)
  expect(pill.querySelector("[aria-hidden]")?.innerHTML).toBe(objectGlyph.bird)
})
