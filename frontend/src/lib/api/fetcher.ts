export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`HTTP ${status}`) // never the server's text
    this.name = "ApiError"
  }
}

// A 4xx answer won't change on a retry; a 5xx or a network error might.
export function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiError && error.status < 500)
}

// Live reads (the picture, the alarms) retry until they succeed, with the default backoff (capped at 30 s). Only a
// reconnect reads them again, and the stream may stay up: giving up would leave the screen without them for good.
export const retryLive = (_count: number, error: unknown) => isRetryable(error)

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body != null && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("Content-Type", "application/json")
  }

  const response = await fetch(url, { ...init, headers }) // relative: same origin (dev: rewritten)

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
