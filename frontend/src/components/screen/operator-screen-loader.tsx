"use client"

import dynamic from "next/dynamic"

import { OperatorScreenSkeleton } from "./operator-screen-skeleton"

// ssr: false is only allowed inside a Client Component, which is why this file exists.
// The screen uses window, localStorage, EventSource and Leaflet: it must never prerender.
const OperatorScreen = dynamic(() => import("./operator-screen").then((m) => m.OperatorScreen), {
  ssr: false,
  loading: () => <OperatorScreenSkeleton />,
})

export function OperatorScreenLoader() {
  return <OperatorScreen />
}
