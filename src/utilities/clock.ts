// How the site writes a time of day, wherever it comes from (Site settings, the About page or the
// church calendar): "9:45 am", with a lowercase am or pm, as editors type them in Site settings.
// A no-break space joins the time and its am or pm, so a line never ends between them. No server
// code, so pages, the admin and the tests can all use it.

// Between a time and its am or pm
const NO_BREAK = '\u00a0'

/** "9:45 am", from a time of day on a 24-hour clock */
export function formatClock({ hour, minute }: { hour: number; minute: number }): string {
  const period = hour < 12 ? 'am' : 'pm'
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')}${NO_BREAK}${period}`
}

/** "9:45 am", from a time of day written "09:45" */
export function formatTimeOfDay(time: string): string {
  const [hour, minute] = time.split(':').map(Number)
  return formatClock({ hour, minute })
}

/**
 * The same, as a date-fns pattern, for the dates Payload's admin writes with date-fns (lists'
 * columns, a document's Created and Updated): "aaa" is a lowercase am or pm
 */
export const CLOCK_PATTERN = `h:mm${NO_BREAK}aaa`

/**
 * A time, or a range of them, from Intl's formatToParts or formatRangeToParts in English, written
 * as formatClock writes one: "10:30 – 11:45 am", "Fri 6:00 pm". Only Intl's own am and pm change,
 * never the same letters in anything else.
 */
export function clockFromParts(parts: Intl.DateTimeFormatPart[]): string {
  return parts
    .map((part, index) => {
      if (part.type === 'dayPeriod') return part.value.toLowerCase()
      // The space before am or pm: a plain one, or Intl's narrow no-break space
      if (parts[index + 1]?.type === 'dayPeriod') return part.value.replace(/\s+$/, NO_BREAK)
      return part.value
    })
    .join('')
}
