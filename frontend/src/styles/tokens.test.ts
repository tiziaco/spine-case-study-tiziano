import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

// The design tokens are CSS variables: light in :root, dark in .dark. A theme switch is pure CSS, so both themes must
// define the same names, and nothing may come from the network (the site is offline).
const css = readFileSync("src/styles/globals.css", "utf8")
const block = (selector: string) => css.split(`${selector} {`)[1].split("}")[0]
const names = (body: string) => [...body.matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort()
const TOKENS = ["bg", "surface", "raised", "line", "fg", "fg-muted", "map", "map-grid", "zone", "object",
  "alarm", "alarm-text", "on-alarm", "ok", "caution", "review"]

it("defines the same variables for light and dark", () => {
  expect(names(block(":root"))).toEqual(names(block(".dark")))
})

it("defines every design token in both themes", () => {
  for (const sel of [":root", ".dark"]) expect(names(block(sel))).toEqual(expect.arrayContaining(TOKENS))
})

it("loads no font from the network", () => {
  expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\//)
})
