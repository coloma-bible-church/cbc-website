// The Google status panel's "Weekly services" line: whether the pages that show the church's
// services (home, About, Contact) get what they should from the calendar. serviceCheck is pure, so
// it can be tested with plain data; getServiceCheck reads what it needs and never throws.
import type { WeeklyService } from '@/events/arrange'
import { sameTitle, serviceLine } from '@/events/weekly'
import { resolveServiceRows, type RowWithService, shownService } from '@/AboutPage/serviceRows'
import { clockFromParts } from '@/utilities/clock'
import { SERVICES, TIME_ZONE } from '@/sermons/services'

import type { WeeklyServices } from './weeklyServices'

const HELP = 'docs/OPERATIONS.md, “Weekly services and cancellations”'

/** The "Weekly services" line: a GoogleCheck (./status) with its notes */
export type ServiceCheck = {
  /**
   * ok: the pages show the services as they should. attention: something needs fixing in Google
   * Calendar or on the About page. skipped: not checked, since the calendar can't be read here.
   */
  state: 'ok' | 'attention' | 'skipped'
  summary: string
  /** What needs fixing, one note each; empty when ok */
  notes: string[]
  /** For information only: nothing to fix */
  info: string[]
}

export type ServiceCheckInput = {
  weekly: WeeklyServices
  /** The published About page's service rows; null when they couldn't be read */
  rows: readonly RowWithService[] | null
  /** The sermon service labels that have at least one sermon; null when they couldn't be read */
  sermonLabels: readonly string[] | null
  /** Whether the calendar itself can be read just now (its own check passed) */
  calendarReadable: boolean
}

const titles = (services: readonly WeeklyService[]) => [
  ...new Set(services.map((service) => service.title)),
]

// "A, B and C"
const listed = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

const when = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})

/** Compares the weekly services the calendar holds with what the About rows and the sermons use */
export function serviceCheck({
  weekly,
  rows,
  sermonLabels,
  calendarReadable,
}: ServiceCheckInput): ServiceCheck {
  const notes: string[] = []
  const info: string[] = []
  const services = weekly.services
  const unread = weekly.source === 'none'

  if (unread) {
    notes.push(
      'The website hasn’t read the calendar yet, so the home, About and Contact pages show no ' +
        'service times.',
    )
  } else if (!services.length) {
    notes.push(
      'The calendar has no weekly events (an event that repeats every week), so the home, ' +
        'About and Contact pages show no service times.',
    )
  }

  // The About rows that lead nowhere, and the weekly events no row shows
  let shown: WeeklyService[] = []
  if (rows && !unread) {
    const resolved = resolveServiceRows(rows, services)
    shown = resolved.flatMap((row) => {
      const service = shownService(row)
      return service ? [service] : []
    })
    for (const row of resolved) {
      if (row.status === 'gone') {
        notes.push(
          `About page > Services has “${row.key.title}”, which is no longer a weekly event on the ` +
            'calendar, so the About, home and Contact pages leave it out. Pick another service ' +
            'for that row, or delete it.',
        )
      }
    }
    if (!rows.length && services.length) {
      notes.push(
        'About page > Services has no rows, so the home, About and Contact pages show no ' +
          'service times.',
      )
    }
    for (const service of services) {
      if (!shown.includes(service)) {
        info.push(
          `“${serviceLine(service)}” meets every week on the calendar but has no row on the ` +
            'About page, so only the Events pages list it.',
        )
      }
    }
  }

  // Sermons are filed under services whose labels are the calendar's titles
  if (sermonLabels && !unread) {
    for (const label of sermonLabels) {
      if (services.some((service) => sameTitle(service.title, label))) continue
      const has = services.length
        ? `the calendar has: ${listed(titles(services).map((title) => `“${title}”`))}`
        : 'the calendar has no weekly events'
      notes.push(
        `Sermons are filed under the service “${label}”, but no weekly event on the calendar ` +
          `has that title (${has}). Retitle the event in Google Calendar, or tell the webmaster, ` +
          `who can rename the sermons’ service (${HELP}).`,
      )
    }
  }

  if (!calendarReadable && !unread) {
    const date =
      weekly.source === 'saved' && weekly.savedAt
        ? ` it read on ${clockFromParts(when.formatToParts(Date.parse(weekly.savedAt)))}`
        : ' it read earlier'
    info.push(
      `The website can’t read the calendar right now, so the pages show the weekly services${date}.`,
    )
  }

  if (notes.length) {
    return {
      state: 'attention',
      summary: 'These need fixing so the pages show the right services.',
      notes,
      info,
    }
  }
  return {
    state: 'ok',
    summary:
      `The home, About and Contact pages show ${shown.length === 1 ? '1 weekly service' : `${shown.length} weekly services`} ` +
      `from the calendar: ${shown.map(serviceLine).join('; ')}.`,
    notes,
    info,
  }
}

/** The check, reading what it needs; a part it can't read is left out of the comparison */
export async function getServiceCheck(calendarReadable: boolean): Promise<ServiceCheck> {
  try {
    const [{ getWeeklyServices }, { getAboutPage, withAboutDefaults }] = await Promise.all([
      import('./weeklyServices'),
      import('@/AboutPage/data'),
    ])
    const [weekly, rows, sermonLabels] = await Promise.all([
      getWeeklyServices(),
      getAboutPage()
        .then((about) => withAboutDefaults(about).services ?? [])
        .catch(() => null),
      usedSermonLabels(),
    ])
    return serviceCheck({ weekly, rows, sermonLabels, calendarReadable })
  } catch {
    return {
      state: 'skipped',
      summary: 'Not checked: the weekly services couldn’t be read.',
      notes: [],
      info: [],
    }
  }
}

// The labels of the sermon services (other than Other) that have sermons
async function usedSermonLabels(): Promise<string[] | null> {
  try {
    const { payloadClient } = await import('@/utilities/payloadClient')
    const payload = await payloadClient()
    const used = await Promise.all(
      SERVICES.filter(({ value }) => value !== 'other').map(async ({ value, label }) => {
        const { totalDocs } = await payload.count({
          collection: 'sermons',
          where: { service: { equals: value } },
          overrideAccess: true,
        })
        return totalDocs ? [label] : []
      }),
    )
    return used.flat()
  } catch {
    return null
  }
}
