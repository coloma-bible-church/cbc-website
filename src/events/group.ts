// How the events page arranges the calendar's events. No server code.
import { type CalendarEvent, eventStartDay } from '@/google/events'
import { localDate } from '@/sermons/services'

export type EventMonth = {
  /** YYYY-MM */
  key: string
  /** "December 2026" */
  label: string
  events: CalendarEvent[]
}

const monthFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** "December 2026", from YYYY-MM */
export const monthLabel = (key: string) => monthFormat.format(new Date(`${key}-15T12:00:00Z`))

/**
 * Groups events (soonest first) by the month they start in Coloma. One that started earlier but
 * is still going on belongs to this month, where people will look for it.
 */
export function groupEventsByMonth(events: CalendarEvent[], now: Date = new Date()): EventMonth[] {
  const today = localDate(now)
  const months: EventMonth[] = []
  for (const event of events) {
    const day = eventStartDay(event)
    const key = (day < today ? today : day).slice(0, 7)
    let month = months.find((m) => m.key === key)
    if (!month) {
      month = { key, label: monthLabel(key), events: [] }
      months.push(month)
    }
    month.events.push(event)
  }
  return months.sort((a, b) => a.key.localeCompare(b.key))
}
