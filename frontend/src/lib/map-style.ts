import { DivIcon, type PathOptions } from "leaflet"

import type { AlarmLook } from "@/lib/api/alarms"
import type { SensorHealth } from "@/lib/api/picture"
import type { ObjectClass } from "@/lib/api/site"
import { objectGlyph } from "@/lib/object-glyph"

// Leaflet layers are styled by CSS classes (globals.css, "Map"), which read the theme's tokens: a theme switch is
// pure CSS and never restyles a layer. Here only what is not a colour: class names, widths, dashes, sizes.
// Leaflet reads `className` only when it creates a path: a layer whose class changes must be created again (a key).

export const zoneStyle: PathOptions = { className: "map-zone", weight: 1.5 }

export const bufferStyle: PathOptions = { className: "map-buffer", weight: 1, dashArray: "6 4" }

// From a sensor to the focused alarm's object while the sensor detects it: thin, dashed, neutral. Decorative: never
// takes the pointer from the zones under it.
export const sensorLineStyle: PathOptions = {
  className: "map-sensor-line",
  weight: 1.5,
  dashArray: "5 4",
  interactive: false,
}

export const sensorRadius = 5

// Booting: amber outline. Silent: amber and dashed. Highlighted (its popover row is hovered, or it has a line to the
// focused object): a thicker outline.
export function sensorStyle(state: SensorHealth["state"], highlighted: boolean): PathOptions {
  return {
    className: `map-sensor map-sensor--${state}${highlighted ? " map-sensor--highlighted" : ""}`,
    weight: 2,
    dashArray: state === "silent" ? "3 3" : undefined,
  }
}

// By glyph (lib/object-glyph.ts), so the operator can tell a drone from a bird at a glance; every class the same
// 14 px. One constant per class: react-leaflet only calls setIcon when the icon object changes, so a 1 Hz update never
// touches the DOM of a marker. Anchored at the centre (Leaflet's default).
export const objectIcon: Record<ObjectClass, DivIcon> = {
  drone: objectDivIcon("drone"),
  person: objectDivIcon("person"),
  vehicle: objectDivIcon("vehicle"),
  bird: objectDivIcon("bird"),
  unknown: objectDivIcon("unknown"),
}

// The object a focused alarm is about, outside that alarm's life (before it opens, after it closes): the same glyph
// plus a neutral ring (CSS). Its own constant set, since a changed className is a new layer, not an update.
export const focusedObjectIcon: Record<ObjectClass, DivIcon> = {
  drone: objectDivIcon("drone", true),
  person: objectDivIcon("person", true),
  vehicle: objectDivIcon("vehicle", true),
  bird: objectDivIcon("bird", true),
  unknown: objectDivIcon("unknown", true),
}

function objectDivIcon(objectClass: ObjectClass, focused = false): DivIcon {
  const className = `map-object map-object--${objectClass}${focused ? " map-object--focused" : ""}`
  return new DivIcon({ className, html: objectGlyph[objectClass], iconSize: [14, 14] })
}

// An alarmed object: its alarm's number in a disc, solid red until acknowledged, then a red outline; a dashed red
// outline once it has left the zone, while unacknowledged; `ring` while its row is highlighted. Cached, so the same inputs give the same icon object: react-leaflet calls setIcon (rebuilding
// the marker's element) only when the icon object changes, not at every 1 Hz update.
const alarmPinIcons = new Map<string, DivIcon>()

export function alarmPinIcon(label: number, look: AlarmLook, ring: boolean): DivIcon {
  const key = `${label}:${look}:${ring}`
  let icon = alarmPinIcons.get(key)
  if (!icon) {
    icon = new DivIcon({
      className: `alarm-pin alarm-pin--${look}${ring ? " alarm-pin--ring" : ""}`,
      html: String(label),
      iconSize: [26, 26],
    })
    alarmPinIcons.set(key, icon)
  }
  return icon
}
