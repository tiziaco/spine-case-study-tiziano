import { useEffect } from "react"
import { useMap } from "react-leaflet"

// A request to show a place on the map. `seq` makes each request new, also for the same place twice.
export type MapFocusRequest = { lat: number; lon: number; seq: number }

// Close enough to tell one object from its neighbours.
const FOCUS_ZOOM = 18

// Inside the MapContainer: flies to each new request, zooming in to FOCUS_ZOOM unless already closer.
export function MapFocus({ focus }: { focus: MapFocusRequest | null }) {
  const map = useMap()
  // Primitives, so a re-render with an equal request does not fly again.
  const { lat, lon, seq } = focus ?? {}
  useEffect(() => {
    if (lat === undefined || lon === undefined || seq === undefined) return
    map.flyTo([lat, lon], Math.max(map.getZoom(), FOCUS_ZOOM))
  }, [map, lat, lon, seq])
  return null
}
