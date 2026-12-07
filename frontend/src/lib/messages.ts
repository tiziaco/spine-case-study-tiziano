// All user-facing copy, including error copy. The server's own text never reaches the UI.
export const messages = {
  app: {
    title: "Site picture", // the tab and the top bar
  },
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
    stale: "No new data",
    unreachable: "Server unreachable",
  },
  map: {
    unavailable: "The site map could not be loaded.",
    buffer: (zone: string, metres: number) => `${zone}: ${metres} m buffer`,
    object: (objectClass: string, sensors: string[]) => `${objectClass} · seen by ${sensors.join(", ")}`,
    alarmTarget: (n: number) => `Alarm ${n}`,
    sensor: (id: string, state: "booting" | "silent" | null) => (state === null ? id : `${id} · ${state}`),
  },
  connection: {
    unreachable: "Can't reach the server. The map and alarms will load when it's back.",
    reconnecting: "Connection lost. Alarms and the live picture are not updating.",
    stale: (seconds: number) => `No sensor data for ${seconds} s. Alarms and the live picture may be out of date.`,
  },
  alarms: {
    none: "No alarms.",
    nextUp: "Next up",
    nextUpHint: "oldest unacknowledged first",
    waiting: (n: number) => `Waiting · ${n}`,
    inHand: (n: number) => `In hand · ${n}`,
    inHandEmpty: "Acknowledged alarms that are still open appear here.",
    closedGroup: (n: number) => `Closed · ${n} in the last 15 min`,
    nothingToAck: "Nothing to acknowledge.",
    acknowledge: "Acknowledge",
    ack: "Ack",
    acknowledged: "Alarm acknowledged.",
    unacknowledged: "unacknowledged",
    showOnMap: "Show on map",
    replay: "Replay",
    replayAlarm: (n: number) => `Replay alarm ${n}`,
    replayUnavailable: "No saved pictures from when it opened", // past the 15 minutes kept, or lost in a restart
    label: (n: number) => `Alarm ${n}`,
    entered: (time: string) => `Entered ${time}`,
    // The Next up card's status pill: where the object is, or how the alarm ended.
    status: {
      inside: "Inside the zone",
      left: (duration: string) => `Left the zone ${duration} ago`,
      leftAt: (time: string) => `Left the zone at ${time}`, // no picture clock
      lost: (time: string) => `Lost at ${time}`,
      interrupted: (time: string) => `Interrupted at ${time}`,
    },
    seenByCaption: "Seen by",
    sensorChip: (id: string, detecting: boolean) => `${id} · ${detecting ? "detecting" : "saw it"}`,
    pinLabel: (objectClass: string, duration: string) => `${objectClass} ${duration}`,
    pinLeftLabel: (objectClass: string, duration: string) => `${objectClass} · left ${duration} ago`, // out of its zone, unacknowledged
    pinSelectHint: "click to replay", // after the pin label, on hover
    closedAt: (reason: string, time: string) => `${reason} at ${time}`,
    acknowledgedBy: (operator: string, time: string) => `acknowledged by ${operator} at ${time}`,
  },
  // The object pill on the alarm card and rows.
  objectClass: { drone: "Drone", person: "Person", vehicle: "Vehicle", bird: "Bird", unknown: "Unknown" },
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
    live: "Live", // the time is in the mode pill
  },
  review: {
    tag: "Review",
    backToLive: "Back to live",
    at: (time: string) => `Picture from ${time}`, // the tag says "Review"
    ago: (duration: string) => `${duration} ago`,
    gap: (time: string) => `none saved at ${time}`,
    none: (time: string) => `No picture saved for ${time}`,
    loading: (time: string) => `Loading ${time}…`,
    loadingNext: "Loading…",
    replaying: (n: number) => `Replaying alarm ${n}`,
    failed: (time: string) => `The picture for ${time} could not be loaded`,
  },
} as const
