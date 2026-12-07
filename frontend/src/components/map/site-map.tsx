import "leaflet/dist/leaflet.css"

import { latLngBounds, type LatLngBounds } from "leaflet"
import { useMemo } from "react"
import { MapContainer, ScaleControl } from "react-leaflet"

import type { AlarmLabels, AlarmMark } from "@/lib/api/alarms"
import type { PictureObject, SensorHealth } from "@/lib/api/picture"
import type { Site } from "@/lib/api/site"
import type { Highlight } from "@/lib/highlight"
import { cn } from "@/lib/utils"

import { type MapFocusRequest, MapFocus } from "./map-focus"
import { ObjectMarkers } from "./object-markers"
import { SensorMarkers } from "./sensor-markers"
import { ZoneLayer } from "./zone-layer"

// Vector layers only, no tile layer: the site is offline. Fitted to the site once, on mount.
// Re-renders at 1 Hz with the objects. The zone layer is memoised on the site, the sensor layer on the site and the
// sensor states, so they don't.
type SiteMapProps = {
  site: Site
  objects: PictureObject[]
  alarmed: Map<string, AlarmMark>
  labels: AlarmLabels
  nextAlarmId: string | null // the Next up alarm: its pin keeps its label
  atMs: number | null // the clock of the picture on screen: the pins' durations
  sensorStates: SensorHealth[]
  highlight: Highlight // what the list or the sensors popover points at
  onHighlight: (highlight: Highlight) => void // a pin is hovered
  focus: MapFocusRequest | null // Show on map
}

export function SiteMap({
  site,
  objects,
  alarmed,
  labels,
  nextAlarmId,
  atMs,
  sensorStates,
  highlight,
  onHighlight,
  focus,
}: SiteMapProps) {
  const bounds = useMemo(() => siteBounds(site), [site])
  // `site-map` scopes the map's CSS (globals.css); `has-highlight` dims everything but the highlighted alarm.
  return (
    <div className={cn("site-map h-full", highlight?.kind === "alarm" && "has-highlight")}>
      <MapContainer
        bounds={bounds}
        boundsOptions={{ padding: [24, 24] }}
        zoomSnap={0.25}
        attributionControl={false}
        className="h-full w-full"
      >
        <ScaleControl imperial={false} />
        <ZoneLayer zones={site.zones} />
        <SensorMarkers
          sensors={site.sensors}
          states={sensorStates}
          highlightedId={highlight?.kind === "sensor" ? highlight.id : null}
        />
        <ObjectMarkers
          objects={objects}
          alarmed={alarmed}
          labels={labels}
          nextAlarmId={nextAlarmId}
          highlightedAlarmId={highlight?.kind === "alarm" ? highlight.id : null}
          atMs={atMs}
          onHighlight={(id) => onHighlight(id === null ? null : { kind: "alarm", id })}
        />
        <MapFocus focus={focus} />
      </MapContainer>
    </div>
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
