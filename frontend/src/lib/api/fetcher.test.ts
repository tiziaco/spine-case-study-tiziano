import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError, apiFetch } from "./fetcher"

function mockFetch(response: Response) {
  const fn = vi.fn().mockResolvedValue(response)
  vi.stubGlobal("fetch", fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe("apiFetch", () => {
  it("returns the parsed body", async () => {
    mockFetch(Response.json({ status: "ok" }))
    await expect(apiFetch("/api/health")).resolves.toEqual({ status: "ok" })
  })

  it("sets a JSON content type when sending a body", async () => {
    const fetch = mockFetch(Response.json({}))
    await apiFetch("/api/x", { method: "POST", body: "{}" })
    const headers = fetch.mock.calls[0][1].headers as Headers
    expect(headers.get("content-type")).toBe("application/json")
  })

  it("throws ApiError with the status and body, never the server's message", async () => {
    mockFetch(Response.json({ error: "NOT_FOUND", message: "server words" }, { status: 404 }))
    const error = await apiFetch("/api/x").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 404, body: { error: "NOT_FOUND" }, message: "HTTP 404" })
  })
})
