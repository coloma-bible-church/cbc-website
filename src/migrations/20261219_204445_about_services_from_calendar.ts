import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * The About page's services point at the church's weekly services on its Google Calendar, which
 * now give the site its service names and times, instead of at Site settings' services. Each row
 * gets `calendar_service`: the service's title, day of the week and start time as Site settings
 * has them, written as the site writes such a key (serviceKey in src/events/weekly.ts), with the
 * calendar's titles for the three services named otherwise there. The site looks each up among the
 * calendar's services (src/AboutPage/serviceRows.ts), so a title or time that differs a little is
 * still found.
 *
 * Release 1 of 2: the rows' old `service` and `name` columns, and Site settings' services, stay in
 * the database. The build before this one reads them while a deploy runs (and again after a
 * rollback); a later release drops them.
 */

type SiteService = { id: string; name: string | null; day: string | null; time: string | null }
type AboutRow = { id: number | string; name: string | null; service: string | null }

// Site settings' services until it's first saved, with the ids they keep when it is
// (DEFAULT_SERVICE_TIMES in src/SiteSettings/format.ts, which goes away). Written out here, so this
// migration does the same whatever the code says later.
const DEFAULT_SITE_SERVICES: SiteService[] = [
  { id: 'sunday-school', name: 'Sunday School', day: 'sunday', time: '9:45 am' },
  { id: 'sunday-morning-worship', name: 'Sunday Morning Worship', day: 'sunday', time: '11:00 am' },
  { id: 'sunday-evening-worship', name: 'Sunday Evening Worship', day: 'sunday', time: '6:00 pm' },
  {
    id: 'wednesday-evening',
    name: 'Wednesday Evening Bible Study and Prayer Meeting',
    day: 'wednesday',
    time: '6:30 pm',
  },
]

const sameName = (name: string | null | undefined) => (name ?? '').trim().toLowerCase()

// The calendar's titles (decided on 2026-12-19) for the services Site settings named with their day
const CALENDAR_TITLES = new Map([
  ['sunday morning worship', 'Morning Worship'],
  ['sunday evening worship', 'Evening Worship'],
  ['wednesday evening bible study and prayer meeting', 'Bible Study and Prayer Meeting'],
])

/** A service's title on the calendar, from its name in Site settings; others as typed */
export const calendarTitle = (name: string | null | undefined): string =>
  CALENDAR_TITLES.get(sameName(name)) ?? (name ?? '').trim()

// The days Site settings stores, Sunday first: the calendar's weekday numbers, 0 for Sunday
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/**
 * A time as Site settings took it ("9:45 am", "6 PM", "6:30 p.m.", "noon", "18:30") as the
 * calendar's "09:45" and "18:00"; null if it isn't one
 */
export function clockTime(value: string | null | undefined): string | null {
  const text = (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  let hour: number
  let minute: number
  const twelveHour = /^(\d{1,2})(?:[:.](\d{2}))? ?([ap])\.? ?m?\.?$/.exec(text)
  const twentyFourHour = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (text === 'noon') {
    ;[hour, minute] = [12, 0]
  } else if (twelveHour) {
    ;[hour, minute] = [Number(twelveHour[1]), Number(twelveHour[2] ?? 0)]
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (twelveHour[3] === 'p' ? 12 : 0)
  } else if (twentyFourHour) {
    ;[hour, minute] = [Number(twentyFourHour[1]), Number(twentyFourHour[2])]
  } else {
    return null
  }
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * What a row's `calendar_service` becomes: its Site settings service's title (as the calendar
 * names it), day and time, as `["Morning Worship",0,"11:00"]`. With its service gone from Site
 * settings (or none picked), the row's own name, with no day or time, which the site still finds
 * by title; with neither, null, and the admin asks for a service.
 */
export function calendarServiceOf(row: AboutRow, services: SiteService[]): string | null {
  const service = row.service ? services.find(({ id }) => id === row.service) : undefined
  const title = calendarTitle(service?.name) || calendarTitle(row.name)
  if (!title) return null
  const weekday = service?.day ? DAYS.indexOf(service.day) : -1
  return JSON.stringify([title, weekday >= 0 ? weekday : null, clockTime(service?.time)])
}

/** The About page's service rows, published and in the versions (drafts and autosaves too) */
const TABLES = ['about_page_services', '_about_page_v_version_services'] as const

/**
 * Fills in `calendar_service` for each About service row without one, published and in every
 * saved version, from Site settings as saved or, if it was never saved, its defaults, as the site
 * read it then. A row that has one is left as it is.
 */
export async function fillCalendarServices(db: MigrateUpArgs['db']): Promise<void> {
  const saved = (await db.execute(sql`SELECT 1 FROM "site_settings" LIMIT 1`)).rows.length > 0
  const services = saved
    ? ((
        await db.execute(
          sql`SELECT "id", "name", "day", "time" FROM "site_settings_service_times" ORDER BY "_parent_id", "_order"`,
        )
      ).rows as SiteService[])
    : DEFAULT_SITE_SERVICES
  for (const table of TABLES) {
    const rows = (
      await db.execute(
        sql`SELECT "id", "name", "service" FROM ${sql.identifier(table)} WHERE "calendar_service" IS NULL`,
      )
    ).rows as AboutRow[]
    const byKey = new Map<string, AboutRow['id'][]>()
    for (const row of rows) {
      const key = calendarServiceOf(row, services)
      if (key) byKey.set(key, [...(byKey.get(key) ?? []), row.id])
    }
    for (const [key, ids] of byKey) {
      // A few hundred at a time, well within what one statement may hold
      for (let start = 0; start < ids.length; start += 500) {
        const some = ids.slice(start, start + 500).map((id) => sql`${id}`)
        await db.execute(
          sql`UPDATE ${sql.identifier(table)} SET "calendar_service" = ${key} WHERE "id" IN (${sql.join(some, sql`, `)})`,
        )
      }
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "about_page_services" ADD COLUMN "calendar_service" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN "calendar_service" varchar;`)
  await fillCalendarServices(db)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // The rows' Site settings services are still there, as the build before this one reads them
  await db.execute(sql`
   ALTER TABLE "about_page_services" DROP COLUMN "calendar_service";
  ALTER TABLE "_about_page_v_version_services" DROP COLUMN "calendar_service";`)
}
