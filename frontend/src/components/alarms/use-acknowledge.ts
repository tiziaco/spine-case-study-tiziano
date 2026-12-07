import { toast } from "sonner"

import { type Alarm, useAcknowledgeAlarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { OPERATOR } from "@/lib/operator"

// Acknowledge as the signed-in operator, and say so with a toast once the server has it. Ignores the second click of
// a double-click (`detail` is the click count; 0 from the keyboard): the first one moves the alarm out of the way, and
// the second would land on the alarm that slid into its place, unseen.
export function useAcknowledge(alarm: Alarm): { acknowledge: (event: { detail: number }) => void; isPending: boolean } {
  const { mutate, isPending } = useAcknowledgeAlarm()
  const acknowledge = (event: { detail: number }) => {
    if (event.detail > 1) return
    mutate({ alarmId: alarm.id, operator: OPERATOR }, { onSuccess: () => toast.success(messages.alarms.acknowledged) })
  }
  return { acknowledge, isPending }
}
