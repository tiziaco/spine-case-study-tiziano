import type { PathOptions } from "leaflet"

import type { SensorKind } from "@/lib/api/site"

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

export const sensorStyle: Record<SensorKind, PathOptions> = {
  camera: { color: "#1e3a8a", weight: 2, fillColor: "#3b82f6", fillOpacity: 1 },
  rf: { color: "#4c1d95", weight: 2, fillColor: "#8b5cf6", fillOpacity: 1 },
}
