// All user-facing copy, including error copy. The server's own text never reaches the UI.
export const messages = {
  errors: {
    notFound: "Not found.",
    validation: "Some of the data is invalid.",
    unavailable: "The service is busy. Try again in a moment.",
    generic: "Something went wrong. Please try again.",
  },
  status: {
    checking: "Checking backend…",
    ok: "Backend up",
    down: "Backend unreachable",
  },
  map: {
    unavailable: "The site map could not be loaded.",
    buffer: (zone: string, metres: number) => `${zone}: ${metres} m buffer`,
    object: (objectClass: string, sensors: string[]) => `${objectClass} · seen by ${sensors.join(", ")}`,
  },
  connection: {
    reconnecting: "Connection lost. The picture is not updating.",
    stale: (seconds: number) => `No sensor data for ${seconds} s. The picture may be out of date.`,
  },
  placeholders: {
    alarms: "Alarms",
    timeline: "Timeline",
  },
} as const
