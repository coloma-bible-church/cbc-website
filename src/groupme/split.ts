/**
 * Turning an announcement into GroupMe messages. Shared by the admin's preview and the endpoint
 * that posts, so the editor sees exactly the messages the group will get.
 */

/**
 * GroupMe's limit on one message's text. Lengths are counted as JavaScript does, so an emoji
 * counts as two: that can only make a message shorter than GroupMe allows, never longer.
 */
export const MESSAGE_LIMIT = 1000
/**
 * The longest announcement the admin takes: five full messages, so nobody floods the group by
 * mistake. Even text that splits badly (one long link after another) stays at about ten.
 */
export const MAX_LENGTH = 5000

// Where a message may end, best first: between paragraphs, lines, sentences, then words. Each
// pattern matches the whitespace a message ends on, which is dropped.
const BREAKS = [/\n[^\S\n]*\n\s*/g, /\n\s*/g, /(?<=[.!?…]["'”’)\]]*)\s+/g, /\s+/g]

/** The announcement as it's stored and posted: Windows line endings made plain, ends trimmed */
export function normalizeAnnouncement(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

type Break = { end: number; next: number }

/**
 * Where the first message of text, longer than limit, should end. A break between paragraphs or
 * lines wins as long as the message is at least half full; otherwise a finer one is used, so a
 * short heading doesn't go out on its own when the paragraph after it has to be split anyway.
 */
function firstBreak(text: string, limit: number): Break {
  let fallback: Break | undefined
  for (const pattern of BREAKS) {
    let last: Break | undefined
    for (const match of text.matchAll(pattern)) {
      if (match.index > limit) break
      if (match.index > 0) last = { end: match.index, next: match.index + match[0].length }
    }
    if (last && last.end >= limit / 2) return last
    if (last && (!fallback || last.end > fallback.end)) fallback = last
  }
  if (fallback) return fallback
  // One word longer than a message, such as a long link: cut it, but not inside an emoji
  const lead = text.charCodeAt(limit - 1)
  const end = lead >= 0xd800 && lead <= 0xdbff ? limit - 1 : limit
  return { end, next: end }
}

/**
 * The messages an announcement is posted as, in order: one if it fits, otherwise split between
 * paragraphs or sentences into messages of at most limit characters.
 */
export function splitAnnouncement(text: string, limit = MESSAGE_LIMIT): string[] {
  const parts: string[] = []
  let rest = normalizeAnnouncement(text)
  while (rest.length > limit) {
    const { end, next } = firstBreak(rest, limit)
    parts.push(rest.slice(0, end).trimEnd())
    rest = rest.slice(next).trimStart()
  }
  if (rest) parts.push(rest)
  return parts
}

export type CheckedAnnouncement = {
  /** As it will be stored and posted */
  text: string
  /** The messages it will be posted as */
  parts: string[]
  /** Why it can't be posted, if it can't */
  error?: string
}

const count = (n: number) => n.toLocaleString('en-US')

/** An announcement, split, with anything that stops it being posted */
export function checkAnnouncement(input: string): CheckedAnnouncement {
  const text = normalizeAnnouncement(input)
  if (!text) return { text, parts: [], error: 'Write the announcement first.' }
  if (text.length > MAX_LENGTH) {
    return {
      text,
      parts: [],
      error: `An announcement can be up to ${count(MAX_LENGTH)} characters. This one has ${count(text.length)}.`,
    }
  }
  return { text, parts: splitAnnouncement(text) }
}

/** The announcement's first line, shortened, for the admin's lists */
export function summarize(text: string, max = 80): string {
  // By character rather than code unit, so an emoji isn't cut in half
  const line = Array.from(normalizeAnnouncement(text).split('\n')[0].trim())
  return line.length > max
    ? `${line
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : line.join('')
}
