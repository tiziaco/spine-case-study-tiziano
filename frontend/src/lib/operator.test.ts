import { beforeEach, expect, it } from "vitest"

import { getOperator, saveOperator } from "./operator"

beforeEach(() => localStorage.clear())

it("has no operator until one is saved", () => {
  expect(getOperator()).toBeNull()
})
it("keeps the name trimmed", () => {
  saveOperator("  Tiziano ")
  expect(getOperator()).toBe("Tiziano")
})
it("treats a blank name as no operator", () => {
  saveOperator("Tiziano")
  saveOperator("   ")
  expect(getOperator()).toBeNull()
})
