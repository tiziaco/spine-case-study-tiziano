import { Badge } from "@/components/ui/badge"
import type { ObjectClass } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { objectGlyph } from "@/lib/object-glyph"
import { cn } from "@/lib/utils"

// What the alarm is about: the object's class, with its map glyph. Neutral: the class is not a status.
export function ObjectPill({ objectClass, size }: { objectClass: ObjectClass; size: "lg" | "sm" }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "rounded-full border-line text-fg",
        size === "lg" ? "h-7 gap-2 bg-raised px-3 text-[15px] font-semibold" : "h-5 gap-1.5 px-2 text-xs font-medium",
      )}
    >
      {/* Our own constant markup (lib/object-glyph.ts), never data: safe to inject. */}
      <span
        aria-hidden
        className={cn("block shrink-0", size === "lg" ? "size-3.5" : "size-[11px]")}
        dangerouslySetInnerHTML={{ __html: objectGlyph[objectClass] }}
      />
      {messages.objectClass[objectClass]}
    </Badge>
  )
}
