import { expect, it } from "vitest"

import type { ObjectClass } from "@/lib/api/site"

import { objectGlyph } from "./object-glyph"

const CLASSES: ObjectClass[] = ["drone", "person", "vehicle", "bird", "unknown"]

it("draws every class in the same 14 px box, in the colour of its container", () => {
  for (const cls of CLASSES) {
    expect(objectGlyph[cls]).toMatch(/^<svg [^>]*viewBox="0 0 14 14"/)
    expect(objectGlyph[cls]).toContain("currentColor")
    expect(objectGlyph[cls]).toMatch(/aria-hidden="true"/)
  }
})

it("gives every class its own shape", () => {
  expect(new Set(CLASSES.map((cls) => objectGlyph[cls])).size).toBe(CLASSES.length)
})
