import type { PathOptions } from "leaflet"

import type { AlarmLook } from "@/lib/api/alarms"
import type { ObjectClass, SensorKind } from "@/lib/api/site"

// Leaflet path options, not Tailwind classes. Zones are amber so red stays free for alarms.

export const mapBackground = "#f4f4f5" // no tile layer: the site is offline

export const zoneStyle: PathOptions = {
  color: "#d97706",
  weight: 2,
  fillColor: "#f59e0b",
  fillOpacity: 0.2,
}

export const bufferStyle: PathOptions = {
  color: "#d97706",
  weight: 1,
  dashArray: "6 4",
  fillColor: "#f59e0b",
  fillOpacity: 0.07,
}

export const sensorRadius = 5

// `dashArray: ""` in every style a silent sensor can go back to: react-leaflet restyles with Leaflet's setStyle, which
// keeps any option the new style leaves out, so without it a recovered sensor would stay dashed.
export const sensorStyle: Record<SensorKind, PathOptions> = {
  camera: { color: "#1e3a8a", weight: 2, dashArray: "", fillColor: "#3b82f6", fillOpacity: 1 },
  rf: { color: "#4c1d95", weight: 2, dashArray: "", fillColor: "#8b5cf6", fillOpacity: 1 },
}

// A booting sensor is hollow in its kind's colour; a silent one is grey and dashed, whatever its kind. Neutral on
// purpose: red is for alarms and a lost connection, amber for zones and review.
export const sensorBootingStyle: Record<SensorKind, PathOptions> = {
  camera: { color: "#1e3a8a", weight: 2, dashArray: "", fillColor: "#ffffff", fillOpacity: 1 },
  rf: { color: "#4c1d95", weight: 2, dashArray: "", fillColor: "#ffffff", fillOpacity: 1 },
}

export const sensorSilentStyle: PathOptions = {
  color: "#71717a",
  weight: 2,
  dashArray: "3 3",
  fillColor: "#d4d4d8",
  fillOpacity: 1,
}

export const objectRadius = 6

// By class, so the operator can tell a drone from a bird at a glance. One constant object per class: react-leaflet
// only restyles a marker when its pathOptions object changes, so a 1 Hz update never restyles anything.
export const objectStyle: Record<ObjectClass, PathOptions> = {
  drone: { color: "#155e75", weight: 2, fillColor: "#06b6d4", fillOpacity: 0.9 },
  person: { color: "#14532d", weight: 2, fillColor: "#22c55e", fillOpacity: 0.9 },
  vehicle: { color: "#1f2937", weight: 2, fillColor: "#6b7280", fillOpacity: 0.9 },
  bird: { color: "#78716c", weight: 1, fillColor: "#d6d3d1", fillOpacity: 0.8 },
  unknown: { color: "#52525b", weight: 1, dashArray: "2 2", fillColor: "#ffffff", fillOpacity: 0.8 },
}

export const alarmedRadius = 9

// An object with an open alarm, whatever its class: solid red until acknowledged, then a red outline.
export const alarmStyle: Record<AlarmLook, PathOptions> = {
  unacknowledged: { color: "#7f1d1d", weight: 2, fillColor: "#dc2626", fillOpacity: 1 },
  acknowledged: { color: "#dc2626", weight: 3, fillColor: "#ffffff", fillOpacity: 0.6 },
}
