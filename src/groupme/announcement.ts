/**
 * Checking an announcement before it goes to GroupMe. Shared by the admin's form and the endpoint
 * that posts, so the editor sees exactly what the group will get, and whether it can be posted.
 */

/**
 * The longest announcement: one GroupMe message. GroupMe documents 1,000 characters for a message's
 * text (POST /groups/:id/messages); its bot endpoint documents no limit of its own, so the same is
 * assumed. Lengths are counted as JavaScript does, in UTF-16 code units: most emoji count as two,
 * and some (flags, skin tones, families) as more. That can only make a message shorter than GroupMe
 * allows, never longer.
 */
export const MESSAGE_LIMIT = 1000

/** The announcement as it's stored and posted: Windows line endings made plain, ends trimmed */
export function normalizeAnnouncement(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

/**
 * What goes after the announcement: its own line, a dash and the poster's account name. Every
 * message comes from the same bot, so the name is how the group knows who wrote it.
 */
export const signature = (name: string): string => `\n—${name}`

export type CheckedAnnouncement = {
  /** As it will be stored: the announcement as written, with its ends trimmed */
  text: string
  /** As it will be posted: the announcement and the poster's name, or '' if nothing is written */
  message: string
  /** Why it can't be posted, if it can't */
  error?: string
}

const count = (n: number) => n.toLocaleString('en-US')

/**
 * An announcement as it will be posted, signed with the poster's name, with anything that stops it
 * being posted. The name counts toward GroupMe's limit like the rest.
 */
export function checkAnnouncement(input: string, name: string): CheckedAnnouncement {
  const text = normalizeAnnouncement(input)
  const message = text ? `${text}${signature(name)}` : ''
  if (!text) return { text, message, error: 'Write the announcement first.' }
  if (message.length > MESSAGE_LIMIT) {
    return {
      text,
      message,
      error:
        `GroupMe takes up to ${count(MESSAGE_LIMIT)} characters a message, and this one has ` +
        `${count(message.length)}, counting the ${count(signature(name).length)} that sign it ` +
        'with your name. Shorten it, or post it in two parts.',
    }
  }
  return { text, message }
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
