import { Moon, Sun, SunMoon } from "lucide-react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { messages } from "@/lib/messages"

type Theme = "system" | "dark" | "light"

const ICON = { system: SunMoon, dark: Moon, light: Sun } as const
const SHORT = { system: messages.theme.system, dark: messages.theme.dark, light: messages.theme.light } as const
const LONG = { ...SHORT, system: messages.theme.systemLong } as const

// The theme choice: Auto (the system's), Dark or Light. next-themes stores it and sets the class on <html>; the
// tokens in globals.css do the rest. Before next-themes has mounted the theme is unknown: show Auto, its default.
export function ThemeMenu() {
  const { theme: stored, setTheme } = useTheme()
  const theme: Theme = stored === "dark" || stored === "light" ? stored : "system"
  const Icon = ICON[theme]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="sm" aria-label={messages.theme.label} className="text-fg-muted" />}
      >
        <Icon />
        {SHORT[theme]}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuRadioGroup value={theme} onValueChange={(value: Theme) => setTheme(value)}>
          {(["system", "dark", "light"] as const).map((choice) => {
            const ChoiceIcon = ICON[choice]
            return (
              <DropdownMenuRadioItem key={choice} value={choice} aria-label={SHORT[choice]}>
                <ChoiceIcon />
                {LONG[choice]}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
