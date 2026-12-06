import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { type Site, useSite } from "./site"

const site: Site = { timezone: "Europe/Berlin", zones: [], sensors: [] }
const answer = (status: number, body: unknown = null) => new Response(JSON.stringify(body), { status })

describe("useSite", () => {
  let client: QueryClient
  beforeEach(() => {
    // No retries by default and no wait between them: whatever retries here is the hook's own rule.
    client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
  })
  afterEach(() => vi.unstubAllGlobals())
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

  it("retries a server error until the site loads: nothing else would read it again", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer(500))
      .mockResolvedValueOnce(answer(500))
      .mockResolvedValueOnce(answer(500))
      .mockResolvedValue(answer(200, site))
    vi.stubGlobal("fetch", fetchMock)
    const { result } = renderHook(() => useSite(), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(site)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("does not retry a 4xx: the answer won't change", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => answer(404))
    vi.stubGlobal("fetch", fetchMock)
    const { result } = renderHook(() => useSite(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
