import "leaflet/dist/leaflet.css"

import { latLngBounds, type LatLngBounds } from "leaflet"
import { useMemo } from "react"
import { MapContainer, ScaleControl } from "react-leaflet"

import type { AlarmLook } from "@/lib/api/alarms"
import type { PictureObject } from "@/lib/api/picture"
import type { Site } from "@/lib/api/site"
import { mapBackground } from "@/lib/map-style"

import { ObjectMarkers } from "./object-markers"
import { SensorMarkers } from "./sensor-markers"
import { ZoneLayer } from "./zone-layer"

// Vector layers only, no tile layer: the site is offline. Fitted to the site once, on mount.
// Re-renders at 1 Hz with the objects; the zone and sensor layers are memoised on the site, so they don't.
type SiteMapProps = { site: Site; objects: PictureObject[]; alarmed: Map<string, AlarmLook> }

export function SiteMap({ site, objects, alarmed }: SiteMapProps) {
  const bounds = useMemo(() => siteBounds(site), [site])
  return (
    <MapContainer
      bounds={bounds}
      boundsOptions={{ padding: [24, 24] }}
      zoomSnap={0.25}
      attributionControl={false}
      className="h-full w-full"
      style={{ background: mapBackground }}
    >
      <ScaleControl imperial={false} />
      <ZoneLayer zones={site.zones} />
      <SensorMarkers sensors={site.sensors} />
      <ObjectMarkers objects={objects} alarmed={alarmed} />
    </MapContainer>
  )
}

// What to fit the view to: every sensor and every zone's outline (with its buffer). Framing only, not geometry.
function siteBounds(site: Site): LatLngBounds {
  const zonePoints = site.zones.flatMap((zone) =>
    (zone.buffer_geometry ?? zone.geometry).coordinates[0].map(([lon, lat]) => [lat, lon] as [number, number]),
  )
  const sensorPoints = site.sensors.map((sensor) => [sensor.lat, sensor.lon] as [number, number])
  return latLngBounds([...zonePoints, ...sensorPoints])
}
