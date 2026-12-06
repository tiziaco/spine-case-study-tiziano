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
  alarms: {
    title: "Alarms",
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
  operator: {
    label: "Operator",
    placeholder: "Your name",
    missing: "Enter your name to acknowledge alarms.",
    recording: (name: string) => `Acknowledging as ${name}`,
  },
  placeholders: {
    alarms: "Alarms",
    timeline: "Timeline",
  },
} as const
