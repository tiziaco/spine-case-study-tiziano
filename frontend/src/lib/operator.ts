// The signed-in operator: a fixed demo user, since the case study has no login. An ack records this name, and the
// backend trusts it as sent. With real authentication it would come from the session (DECISIONS.md).
export const OPERATOR = "Alex Rivera"

// "Alex Rivera" → "AR": the first letter of the first two words, for the avatar.
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("")
}
