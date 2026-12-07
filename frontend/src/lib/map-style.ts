import { DivIcon, type PathOptions } from "leaflet"

import type { AlarmLook } from "@/lib/api/alarms"
import type { SensorHealth } from "@/lib/api/picture"
import type { ObjectClass } from "@/lib/api/site"

// Leaflet layers are styled by CSS classes (globals.css, "Map"), which read the theme's tokens: a theme switch is
// pure CSS and never restyles a layer. Here only what is not a colour: class names, widths, dashes, sizes.
// Leaflet reads `className` only when it creates a path: a layer whose class changes must be created again (a key).

export const zoneStyle: PathOptions = { className: "map-zone", weight: 1.5 }

export const bufferStyle: PathOptions = { className: "map-buffer", weight: 1, dashArray: "6 4" }

export const sensorRadius = 5

// Booting: amber outline. Silent: amber and dashed. Highlighted (its popover row is hovered): a thicker outline.
export function sensorStyle(state: SensorHealth["state"], highlighted: boolean): PathOptions {
  return {
    className: `map-sensor map-sensor--${state}${highlighted ? " map-sensor--highlighted" : ""}`,
    weight: 2,
    dashArray: state === "silent" ? "3 3" : undefined,
  }
}

// By shape, so the operator can tell a drone from a bird at a glance: drone diamond, person disc, vehicle square,
// bird small dot, unknown dashed ring. One constant per class: react-leaflet only calls setIcon when the icon object
// changes, so a 1 Hz update never touches the DOM of a marker. Anchored at the centre (Leaflet's default).
export const objectIcon: Record<ObjectClass, DivIcon> = {
  drone: objectDivIcon("drone", 12),
  person: objectDivIcon("person", 12),
  vehicle: objectDivIcon("vehicle", 12),
  bird: objectDivIcon("bird", 6),
  unknown: objectDivIcon("unknown", 12),
}

function objectDivIcon(objectClass: ObjectClass, size: number): DivIcon {
  return new DivIcon({ className: `map-object map-object--${objectClass}`, html: "", iconSize: [size, size] })
}

export const alarmedRadius = 9

// An object with an open alarm, whatever its class: solid red until acknowledged, then a red outline.
export const alarmStyle: Record<AlarmLook, PathOptions> = {
  unacknowledged: { color: "#7f1d1d", weight: 2, fillColor: "#dc2626", fillOpacity: 1 },
  acknowledged: { color: "#dc2626", weight: 3, fillColor: "#ffffff", fillOpacity: 0.6 },
}
