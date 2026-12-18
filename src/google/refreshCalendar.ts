// The job that keeps the events pages fast: it reads from Google what they show most, every 5
// minutes, so a visitor finds a fresh copy instead of waiting for Google (./calendarCache.ts)
import type { Payload, TaskConfig } from 'payload'

import { clearStuckJobs } from '@/bulletins/snapshot'
import { addMonths, monthKey, thisMonth } from '@/events/month'

import type { RefreshOutcome } from './calendarCache'
import { calendarConfigured } from './config'
import { refreshEventYears, refreshMonthEvents } from './monthEvents'
import { refreshUpcomingEvents } from './upcomingEvents'

/**
 * When Payload queues the refresh: every 5 minutes, which is each call to the jobs endpoint (the
 * Logic App's). Pages read Google themselves once their copy is 15 minutes old, so a run or two
 * can be missed without a visitor waiting, and changes still reach the site within 15 minutes.
 */
export const CALENDAR_REFRESH_CRON = '*/5 * * * *'

// How many reads Google is asked for at a time
const AT_ONCE = 4

/**
 * The months the refresh reads, in Coloma's time: every month of this year, which its page
 * (/events/2026) shows together, and next month, a click from this month's page, even in December
 */
export function monthsToRefresh(now: Date = new Date()): string[] {
  const month = thisMonth(now)
  const year = Number(month.slice(0, 4))
  const months = Array.from({ length: 12 }, (_, index) => monthKey(year, index + 1))
  const next = addMonths(month, 1)
  return months.includes(next) ? months : [...months, next]
}

/** What one run did: how many reads it made and how many failed, or why it made none */
export type CalendarRefreshResult = {
  result: 'not-configured' | 'refreshed' | 'failed'
  read: number
  failed: number
}

/**
 * Reads from Google what the events pages show most: the coming events (/events), the calendar's
 * first year (every events page) and monthsToRefresh (this year's page, and this and next
 * month's), a few at a time. Where the calendar isn't set up, does nothing. Failures are logged
 * once for the run; pages meanwhile keep showing what was read last, as when a page's own read
 * fails.
 */
export async function refreshCalendar(
  payload: Payload,
  now: Date = new Date(),
): Promise<CalendarRefreshResult> {
  if (!calendarConfigured()) return { result: 'not-configured', read: 0, failed: 0 }
  const reads: (() => Promise<RefreshOutcome>)[] = [
    refreshUpcomingEvents,
    refreshEventYears,
    ...monthsToRefresh(now).map((key) => () => refreshMonthEvents(key)),
  ]
  const outcomes: RefreshOutcome[] = []
  for (let start = 0; start < reads.length; start += AT_ONCE) {
    outcomes.push(...(await Promise.all(reads.slice(start, start + AT_ONCE).map((read) => read()))))
  }
  const errors = outcomes.flatMap((outcome) => (outcome.ok ? [] : [outcome.error]))
  if (errors.length) {
    payload.logger.error(
      `Couldn’t refresh the church calendar from Google: ${errors.length} of ${reads.length} ` +
        `reads failed, so the events pages show what was read last. ${errors[0]}`,
    )
  }
  return {
    result: errors.length === reads.length ? 'failed' : 'refreshed',
    read: reads.length - errors.length,
    failed: errors.length,
  }
}

/**
 * The Payload job. Like the bulletin's jobs, each call to /api/payload-jobs/run queues it by its
 * cron (when none is waiting already) and runs it once its time comes. Payload deletes finished
 * jobs, so nothing piles up.
 */
export const refreshCalendarTask: TaskConfig<'refreshCalendar'> = {
  slug: 'refreshCalendar',
  label: 'Calendar refresh',
  schedule: [
    {
      cron: CALENDAR_REFRESH_CRON,
      queue: 'default',
      hooks: { beforeSchedule: clearStuckJobs('refreshCalendar') },
    },
  ],
  outputSchema: [
    { name: 'result', type: 'text' },
    { name: 'read', type: 'number' },
    { name: 'failed', type: 'number' },
  ],
  // Failures are logged, and the next run is 5 minutes later
  retries: 0,
  handler: async ({ req }) => ({ output: await refreshCalendar(req.payload) }),
}
