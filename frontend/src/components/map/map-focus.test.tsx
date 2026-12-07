import { render } from "@testing-library/react"
import { useMap } from "react-leaflet"
import { expect, it, vi } from "vitest"

import { MapFocus } from "./map-focus"

vi.mock("react-leaflet", () => ({ useMap: vi.fn() }))

it("flies to each new request once, and zooms in to at least the focus zoom", () => {
  const map = { flyTo: vi.fn(), getZoom: () => 16 }
  vi.mocked(useMap).mockReturnValue(map as unknown as ReturnType<typeof useMap>)
  const { rerender } = render(<MapFocus focus={{ lat: 1, lon: 2, seq: 1 }} />)
  expect(map.flyTo).toHaveBeenCalledExactlyOnceWith([1, 2], 18)
  rerender(<MapFocus focus={{ lat: 1, lon: 2, seq: 1 }} />)
  expect(map.flyTo).toHaveBeenCalledTimes(1)
  rerender(<MapFocus focus={{ lat: 1, lon: 2, seq: 2 }} />)
  expect(map.flyTo).toHaveBeenCalledTimes(2)
})

it("keeps a closer zoom, and does nothing with no request", () => {
  const map = { flyTo: vi.fn(), getZoom: () => 19 }
  vi.mocked(useMap).mockReturnValue(map as unknown as ReturnType<typeof useMap>)
  const { rerender } = render(<MapFocus focus={null} />)
  expect(map.flyTo).not.toHaveBeenCalled()
  rerender(<MapFocus focus={{ lat: 1, lon: 2, seq: 1 }} />)
  expect(map.flyTo).toHaveBeenCalledWith([1, 2], 19)
})
