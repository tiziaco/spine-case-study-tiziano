import { fireEvent, render, screen } from "@testing-library/react"
import { useTheme } from "next-themes"
import { beforeEach, expect, it, vi } from "vitest"

import { messages } from "@/lib/messages"

import { ThemeMenu } from "./theme-menu"

vi.mock("next-themes", () => ({ useTheme: vi.fn() }))

const setTheme = vi.fn()
const mockTheme = (theme: string | undefined) =>
  vi.mocked(useTheme).mockReturnValue({ theme, setTheme, themes: [] } as unknown as ReturnType<typeof useTheme>)

beforeEach(() => setTheme.mockReset())

it.each([
  ["system", messages.theme.system],
  ["dark", messages.theme.dark],
  ["light", messages.theme.light],
  [undefined, messages.theme.system], // before mount
])("shows the current choice: %s", (theme, text) => {
  mockTheme(theme)
  render(<ThemeMenu />)
  expect(screen.getByRole("button", { name: messages.theme.label })).toHaveTextContent(text)
})

it("sets the theme from the menu", async () => {
  mockTheme("system")
  render(<ThemeMenu />)
  fireEvent.click(screen.getByRole("button", { name: messages.theme.label }))
  fireEvent.click(await screen.findByRole("menuitemradio", { name: messages.theme.light }))
  expect(setTheme).toHaveBeenCalledWith("light")
})
