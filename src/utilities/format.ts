// How the site writes a few general things: a count of something, a length of time, a file's size
// and a shortened description. No server code, so pages, the admin and the tests can all use it.

/** "1 sermon", "2 sermons": a count and its noun, plural unless the count is 1 */
export const countOf = (n: number, noun: string, plural = `${noun}s`): string =>
  `${n} ${n === 1 ? noun : plural}`

/** "45 min", "1 hr", "1 hr 5 min": whole minutes in words */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest} min`
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`
}

/** "42 MB" */
export function formatFileSize(bytes?: number | null): string | undefined {
  if (!bytes) return undefined
  return bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1_000))} KB`
    : `${Math.round(bytes / 1_000_000)} MB`
}

/** Shortens text for a meta description, at a word boundary */
export function summarize(text: string, length = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= length) return flat
  return `${flat.slice(0, length).replace(/\s+\S*$/, '')}…`
}
