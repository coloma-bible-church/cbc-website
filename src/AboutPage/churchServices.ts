// The church's services as the home page's Service Times, the Contact page's "Join us" list and
// the home page's description list them: the About page's Services rows, in their order, each
// with its title, day and time from the church's Google Calendar (./serviceRows), so the three
// pages always name the same services alike.
import { cache } from 'react'

import type { WeeklyService } from '@/events/arrange'
import { getWeeklyServices } from '@/google/weeklyServices'
import { getAboutPage, withAboutDefaults } from './data'
import { resolveServiceRows, shownService } from './serviceRows'

/**
 * The services the published About page lists (or, if it was never published, its defaults), as
 * the calendar has them now, in the About page's order: only the rows the calendar has, each
 * service once. None when the website has never read the calendar. Within one page, its metadata
 * included, always the same (React's cache).
 */
export const getChurchServices = cache(async (): Promise<WeeklyService[]> => {
  const [about, weekly] = await Promise.all([getAboutPage(), getWeeklyServices()])
  const rows = withAboutDefaults(about).services ?? []
  return resolveServiceRows(rows, weekly.source === 'none' ? null : weekly.services).flatMap(
    (row) => {
      const service = shownService(row)
      return service ? [service] : []
    },
  )
})
