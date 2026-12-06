import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"

import { messages } from "@/lib/messages"
import { ApiError, isRetryable } from "./fetcher"

export function toastForError(error: unknown) {
  if (!(error instanceof ApiError)) return toast.error(messages.errors.generic)
  if ((error.body as { error?: unknown } | null)?.error === "ALARM_NOT_FOUND") {
    return toast.error(messages.errors.alarmNotFound)
  }
  switch (error.status) {
    case 404:
      return toast.error(messages.errors.notFound)
    case 422:
      return toast.error(messages.errors.validation)
    case 503:
      return toast.error(messages.errors.unavailable)
    default:
      return toast.error(messages.errors.generic)
  }
}

export function makeQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.silentError === true) return // live data: the connection banner owns it
        if (query.state.data !== undefined) return // failed background refetch: data already on screen
        toastForError(error)
      },
    }),
    mutationCache: new MutationCache({ onError: toastForError }), // the operator just acted: always toast
    defaultOptions: {
      queries: {
        staleTime: Infinity, // data is static (site), pushed (live) or fixed (past snapshots)
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 1 && isRetryable(error), // live reads override it: retryLive
      },
    },
  })
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(makeQueryClient)
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
