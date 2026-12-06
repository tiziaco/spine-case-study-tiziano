import { useQuery } from "@tanstack/react-query"

import { apiFetch } from "./fetcher"

// Mirrors app/schemas/health.py (HealthOut) field for field.
export type Health = {
  status: "ok"
  sse_clients: number
}

export const healthKeys = {
  all: ["health"] as const,
}

export function useHealth() {
  return useQuery({
    queryKey: healthKeys.all,
    queryFn: () => apiFetch<Health>("/api/health"),
    meta: { silentError: true }, // shown in the header, not as a toast
  })
}
