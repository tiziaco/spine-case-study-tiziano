import { toast } from "sonner"

import { type Alarm, useAcknowledgeAlarm } from "@/lib/api/alarms"
import { messages } from "@/lib/messages"
import { OPERATOR } from "@/lib/operator"

// Acknowledge as the signed-in operator, and say so with a toast once the server has it.
export function useAcknowledge(alarm: Alarm): { acknowledge: () => void; isPending: boolean } {
  const { mutate, isPending } = useAcknowledgeAlarm()
  const acknowledge = () =>
    mutate({ alarmId: alarm.id, operator: OPERATOR }, { onSuccess: () => toast.success(messages.alarms.acknowledged) })
  return { acknowledge, isPending }
}
