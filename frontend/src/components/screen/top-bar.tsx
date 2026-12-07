import type { ReactNode } from "react"

import { ThemeMenu } from "@/components/theme/theme-menu"
import { messages } from "@/lib/messages"
import { initials, OPERATOR } from "@/lib/operator"

type TopBarProps = {
  clock: ReactNode // the mode pill: live and its clock, or review and T
  connection: ReactNode // the connection pill
  sensors: ReactNode // the sensors pill
}

// "Can I trust what I see?" in three pills, then the theme menu and the signed-in operator, last.
export function TopBar({ clock, connection, sensors }: TopBarProps) {
  return (
    <header className="flex h-12 items-center gap-2.5 border-b border-line bg-surface px-4">
      <h1 className="mr-2 text-sm font-bold tracking-[0.14em] uppercase">{messages.app.title}</h1>
      {clock}
      {connection}
      {sensors}
      <span className="grow" />
      <ThemeMenu />
      <span aria-hidden className="h-6 w-px bg-line" />
      <div className="flex items-center gap-2 text-sm">
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-raised text-xs font-semibold">
          {initials(OPERATOR)}
        </span>
        <span title={messages.operator.signedIn(OPERATOR)}>{OPERATOR}</span>
      </div>
    </header>
  )
}
