// The job that keeps the events pages fast: it reads the calendar snapshot, which every events page
// shows (./calendarSnapshot.ts), every 5 minutes, so a visitor finds a fresh copy instead of
// waiting for Google. It also saves the weekly services it read (./weeklyServices.ts), which the
// home, About and Contact pages show should Google later be out of reach.
import type { Payload, TaskConfig } from 'payload'

import { clearStuckJobs } from '@/bulletins/snapshot'

import { refreshCalendarSnapshot } from './calendarSnapshot'
import { calendarConfigured } from './config'
import { saveWeeklyServices } from './weeklyServices'

/**
 * When Payload queues the refresh: every 5 minutes, which is each call to the jobs endpoint (the
 * Logic App's). Pages read Google themselves once the snapshot is 15 minutes old, so a run or two
 * can be missed without a visitor waiting, and changes still reach the site within 15 minutes.
 */
export const CALENDAR_REFRESH_CRON = '*/5 * * * *'

/** What one run did: read the calendar, couldn't, or had nothing to read */
export type CalendarRefreshResult = { result: 'not-configured' | 'refreshed' | 'failed' }

/**
 * Reads the whole calendar snapshot from Google, replacing what every events page shows at once,
 * and after a good read saves the weekly services when they've changed or the copy is a day old.
 * Where the calendar isn't set up, does nothing. A failure is logged once for the run; pages
 * meanwhile keep showing what was read last, as when a page's own read fails, and the saved copy
 * stays as it was.
 */
export async function refreshCalendar(payload: Payload): Promise<CalendarRefreshResult> {
  if (!calendarConfigured()) return { result: 'not-configured' }
  const outcome = await refreshCalendarSnapshot()
  if (!outcome.ok) {
    payload.logger.error(
      'Couldn’t refresh the church calendar from Google, so the events pages show what was read ' +
        `last. ${outcome.error}`,
    )
    return { result: 'failed' }
  }
  try {
    await saveWeeklyServices(payload)
  } catch (err) {
    // The read itself went well, and the pages show it: only the copy for a later outage is behind
    payload.logger.error(
      'Couldn’t save the church’s weekly services, which the home, About and Contact pages show ' +
        `when the calendar can’t be read. ${(err as Error).message}`,
    )
  }
  return { result: 'refreshed' }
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
  outputSchema: [{ name: 'result', type: 'text' }],
  // Failures are logged, and the next run is 5 minutes later
  retries: 0,
  handler: async ({ req }) => ({ output: await refreshCalendar(req.payload) }),
}
