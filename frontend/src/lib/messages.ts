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
  placeholders: {
    map: "Map",
    alarms: "Alarms",
    timeline: "Timeline",
  },
} as const
