// The operator's name, kept in localStorage so it survives a reload. No login: an ack records this name.
// Read only in the browser: the screen is loaded with ssr: false.

const KEY = "operator"

export const OPERATOR_MAX_LENGTH = 80 // the backend's limit (AckRequest)

// Trimmed; a blank name is no operator.
export function toOperator(input: string): string | null {
  return input.trim() || null
}

export function getOperator(): string | null {
  return localStorage.getItem(KEY)
}

export function saveOperator(input: string): void {
  const operator = toOperator(input)
  if (operator === null) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, operator)
}
