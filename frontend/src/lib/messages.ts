// All user-facing copy, including error copy. The server's own text never reaches the UI.
export const messages = {
  errors: {
    notFound: "Not found.",
    alarmNotFound: "This alarm no longer exists.",
    validation: "Some of the data is invalid.",
    unavailable: "The service is busy. Try again in a moment.",
    generic: "Something went wrong. Please try again.",
  },
  status: {
    connecting: "Connecting…",
    connected: "Feed connected",
    unreachable: "Server unreachable",
  },
  map: {
    unavailable: "The site map could not be loaded.",
    buffer: (zone: string, metres: number) => `${zone}: ${metres} m buffer`,
    object: (objectClass: string, sensors: string[]) => `${objectClass} · seen by ${sensors.join(", ")}`,
    sensor: (id: string, state: "booting" | "silent" | null) => (state === null ? id : `${id} · ${state}`),
  },
  connection: {
    unreachable: "Can't reach the server. The map and alarms will load when it's back.",
    reconnecting: "Connection lost. Alarms and the live picture are not updating.",
    stale: (seconds: number) => `No sensor data for ${seconds} s. Alarms and the live picture may be out of date.`,
  },
  alarms: {
    title: "Alarms",
    titleLive: "Alarms · live",
    none: "No alarms.",
    open: "Open",
    closed: "Closed",
    acknowledge: "Acknowledge",
    acknowledged: "Alarm acknowledged.",
    heading: (objectClass: string, zone: string) => `${objectClass} · ${zone}`,
    since: (time: string, duration: string) => `since ${time} · ${duration}`,
    closedAt: (reason: string, time: string) => `${reason} at ${time}`,
    acknowledgedBy: (operator: string, time: string) => `acknowledged by ${operator} at ${time}`,
    where: (lat: number, lon: number, sensors: string[]) =>
      `${lat.toFixed(5)}, ${lon.toFixed(5)} · ${sensors.join(", ")}`,
  },
  sensors: {
    title: "Sensors",
    pill: (ok: number, total: number) => `Sensors ${ok} of ${total} ok`,
    pillUnknown: "Sensors", // no live picture: no count
    lastKnown: (time: string) => `Last known · ${time}`,
    state: { ok: "OK", booting: "Booting", silent: "Silent" },
    since: (time: string, duration: string) => `since ${time} · ${duration}`,
  },
  theme: {
    label: "Theme",
    system: "Auto",
    systemLong: "Auto · follows system",
    dark: "Dark",
    light: "Light",
  },
  mode: {
    live: "Live",
    review: "Review",
  },
  operator: {
    signedIn: (name: string) => `Signed in as ${name}`,
  },
  timeline: {
    live: (time: string) => `Live · ${time}`,
  },
  review: {
    backToLive: "Back to live",
    at: (time: string) => `Review · picture from ${time}`,
    ago: (duration: string) => `${duration} ago`,
    gap: (time: string) => `none saved at ${time}`,
    none: (time: string) => `Review · no picture saved for ${time}`,
    loading: (time: string) => `Review · loading ${time}…`,
    loadingNext: "Loading…",
    failed: (time: string) => `Review · the picture for ${time} could not be loaded`,
  },
} as const
