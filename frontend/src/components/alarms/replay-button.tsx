import { History } from "lucide-react"
import type { MouseEvent } from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { messages } from "@/lib/messages"
import { cn } from "@/lib/utils"

type ReplayButtonProps = {
  label: number
  startMs: number | null // where the replay starts; null when the alarm opened before the timeline's left end
  pressed: boolean // this alarm is the one being replayed
  size: "lg" | "sm" // lg on the Next up card, sm on a queue row
  onReplay: () => void
}

// The replayed alarm's button stays pressed, in neutral colours, so "selected" reads apart from "hovered".
// The outline and ghost variants' hover and dark classes would grey it: each is overridden.
const PRESSED = "border-fg-muted bg-line text-fg hover:bg-line hover:text-fg dark:border-fg-muted dark:bg-line dark:hover:bg-line"

// Disabled, the button still takes hover (for its tooltip), so the variant's hover background is undone: dimmed,
// transparent, and the same on hover. The aria-disabled selector outranks the variant's hover and dark classes.
const INERT =
  "aria-disabled:opacity-50 aria-disabled:bg-transparent aria-disabled:hover:bg-transparent dark:aria-disabled:bg-transparent dark:aria-disabled:hover:bg-transparent"

// A click on an alarm's card or row is its Replay button: the hover ring says "click me", so a click does something.
// A click on a button inside (Acknowledge, Ack, Show on map, Replay itself) is left to that button alone. A mouse
// shortcut only: the keyboard has the Replay button. Undefined when the alarm cannot be replayed.
export function replayOnClick(startMs: number | null, onReplay: () => void) {
  if (startMs === null) return undefined
  return (event: MouseEvent) => {
    if (!(event.target instanceof Element && event.target.closest("button"))) onReplay()
  }
}

// Review from 3 s before the alarm opened. With no saved picture to start from it is disabled, but stays focusable
// and hoverable (Base UI's focusableWhenDisabled: aria-disabled, not the disabled attribute, so hover still reaches
// the tooltip), and the tooltip says why.
export function ReplayButton({ label, startMs, pressed, size, onReplay }: ReplayButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={size === "lg" ? "outline" : "ghost"}
            size="icon"
            className={cn(
              size === "lg" ? "size-11" : "size-7.5 text-fg-muted aria-disabled:hover:text-fg-muted",
              INERT,
              pressed && PRESSED,
            )}
            aria-label={messages.alarms.replayAlarm(label)}
            aria-pressed={pressed}
            disabled={startMs === null}
            focusableWhenDisabled
            onClick={onReplay}
          />
        }
      >
        <History className={size === "lg" ? "size-5" : "size-4"} />
      </TooltipTrigger>
      <TooltipContent>{startMs === null ? messages.alarms.replayUnavailable : messages.alarms.replay}</TooltipContent>
    </Tooltip>
  )
}
