import { History } from "lucide-react"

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
              size === "lg" ? "size-11" : "size-7.5 text-fg-muted",
              "aria-disabled:opacity-50",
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
