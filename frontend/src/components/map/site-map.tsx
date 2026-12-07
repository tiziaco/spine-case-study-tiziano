import "leaflet/dist/leaflet.css"

import { latLngBounds, type LatLngBounds } from "leaflet"
import { useMemo } from "react"
import { MapContainer, ScaleControl } from "react-leaflet"

import type { Alarm, AlarmLabels, AlarmMark } from "@/lib/api/alarms"
import type { PictureObject, SensorHealth } from "@/lib/api/picture"
import type { Site } from "@/lib/api/site"
import type { HighlightReport } from "@/lib/highlight"
import { cn } from "@/lib/utils"

import { type MapFocusRequest, MapFocus } from "./map-focus"
import { ObjectMarkers } from "./object-markers"
import { SensorLines } from "./sensor-lines"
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
  focusedAlarmId: string | null // the replayed alarm; null in live and in review by dragging
  focusedObject: PictureObject | null // the focused alarm's object, in the picture on screen
  highlightedSensorId: string | null // the sensor whose popover row is hovered
  onHighlight: HighlightReport // an alarm pin is hovered: its row is highlighted, the map does not change
  canSelect: (alarm: Alarm) => boolean // whether a click on its pin can select it
  onSelect: (alarm: Alarm) => void // an alarm pin is clicked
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
  focusedAlarmId,
  focusedObject,
  highlightedSensorId,
  onHighlight,
  canSelect,
  onSelect,
  focus,
}: SiteMapProps) {
  const bounds = useMemo(() => siteBounds(site), [site])
  // Ringed: the sensors with a line, and the hovered popover row, once each. Memoised, so the sensor layer stays
  // memoised: the cache keeps an unchanged `fresh_sensors` array across pictures (structural sharing).
  const freshSensors = focusedObject?.fresh_sensors
  const ringedSensorIds = useMemo(() => {
    const ids = new Set(freshSensors)
    if (highlightedSensorId !== null) ids.add(highlightedSensorId)
    return [...ids]
  }, [freshSensors, highlightedSensorId])
  // `site-map` scopes the map's CSS (globals.css); `has-highlight` dims everything but the focused alarm.
  return (
    <div className={cn("site-map h-full", focusedAlarmId !== null && "has-highlight")}>
      <MapContainer
        bounds={bounds}
        boundsOptions={{ padding: [24, 24] }}
        zoomSnap={0.25}
        attributionControl={false}
        className="h-full w-full"
      >
        <ScaleControl imperial={false} />
        <ZoneLayer zones={site.zones} />
        <SensorLines sensors={site.sensors} object={focusedObject} alarmId={focusedAlarmId} />
        <SensorMarkers sensors={site.sensors} states={sensorStates} highlightedIds={ringedSensorIds} />
        <ObjectMarkers
          objects={objects}
          alarmed={alarmed}
          labels={labels}
          nextAlarmId={nextAlarmId}
          highlightedAlarmId={focusedAlarmId}
          focusedObjectId={focusedObject?.id ?? null}
          focusedLabel={focusedAlarmId === null ? null : (labels.get(focusedAlarmId) ?? null)}
          atMs={atMs}
          onHighlight={onHighlight}
          canSelect={canSelect}
          onSelect={onSelect}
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
