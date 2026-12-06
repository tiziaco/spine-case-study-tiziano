import { memo } from "react"
import { GeoJSON, Tooltip } from "react-leaflet"

import type { Zone } from "@/lib/api/site"
import { bufferStyle, zoneStyle } from "@/lib/map-style"
import { messages } from "@/lib/messages"

// Buffers first, so every zone is drawn on top of them. Leaflet leaves the hole in restricted-core
// unfilled from the polygon's inner ring. Keyed by id and styled with constants: never rebuilt.
// Memoised, so the 1 Hz object updates in the same map don't re-render it.
export const ZoneLayer = memo(function ZoneLayer({ zones }: { zones: Zone[] }) {
  return (
    <>
      {zones.map(
        (zone) =>
          zone.buffer_geometry && (
            <GeoJSON key={`${zone.id}:buffer`} data={zone.buffer_geometry} style={bufferStyle}>
              <Tooltip sticky>{messages.map.buffer(zone.name, zone.buffer_m)}</Tooltip>
            </GeoJSON>
          ),
      )}
      {zones.map((zone) => (
        <GeoJSON key={zone.id} data={zone.geometry} style={zoneStyle}>
          <Tooltip sticky>{zone.name}</Tooltip>
        </GeoJSON>
      ))}
    </>
  )
})
