// Display only. Sorting and durations work on epoch ms: across the end of daylight saving time, a later time
// can read as an earlier one ("02:59:15 GMT+2" is before "02:01:16 GMT+1").

// The timeline's 15 minutes, and how long a closed, acknowledged alarm stays listed.
export const HISTORY_WINDOW_MS = 15 * 60 * 1000

const formatters = new Map<string, Intl.DateTimeFormat>()

// "02:59:15 GMT+2", in the site's zone, always with its offset.
export function formatSiteTime(ms: number, timeZone: string): string {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    // timeStyle cannot be combined with timeZoneName, so the parts are listed.
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "shortOffset",
    })
    formatters.set(timeZone, formatter)
  }
  return formatter.format(ms)
}

// "42 s", "1 min 33 s". Whole seconds, rounded down; never negative (the picture clock restarts on a reconnect).
export function formatDuration(fromMs: number, toMs: number): string {
  const seconds = Math.max(0, Math.floor((toMs - fromMs) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

// To the nearest whole second: one saved picture per second, so nearby slider positions share one.
export function roundToSecond(ms: number): number {
  return Math.round(ms / 1000) * 1000
}
