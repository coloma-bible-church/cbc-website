// @vitest-environment node
import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { resolveServiceRows } from '@/AboutPage/serviceRows'
import type { WeeklyService } from '@/events/arrange'
import { parseServiceKey } from '@/events/weekly'
import {
  calendarServiceOf,
  calendarTitle,
  clockTime,
  down,
  fillCalendarServices,
  up,
} from '@/migrations/20261219_204445_about_services_from_calendar'
import { addOldServiceColumns, saveOldSiteServices } from '../helpers/oldServiceColumns'
import { pgSchema } from '../helpers/pgSchema'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Starting Payload, and on PostgreSQL the down and up change two tables
vi.setConfig({ testTimeout: 60_000 })

// Site settings' four services, as a new site had them (and as the migration writes them out)
const SITE_SERVICES = [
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

// The calendar's four weekly services, as the webmaster titled them on 2026-12-19
const CALENDAR_KEYS = [
  '["Sunday School",0,"09:45"]',
  '["Morning Worship",0,"11:00"]',
  '["Evening Worship",0,"18:00"]',
  '["Bible Study and Prayer Meeting",3,"18:30"]',
]

describe('the migration that points the About page’s services at the calendar', () => {
  it('gives the three services Site settings named with their day the calendar’s titles', () => {
    expect(SITE_SERVICES.map(({ name }) => calendarTitle(name))).toEqual([
      'Sunday School',
      'Morning Worship',
      'Evening Worship',
      'Bible Study and Prayer Meeting',
    ])
    // Whatever their case or spaces; any other name as typed
    expect(calendarTitle(' sunday MORNING worship ')).toBe('Morning Worship')
    expect(calendarTitle(' Lord’s Day Worship ')).toBe('Lord’s Day Worship')
    expect(calendarTitle(null)).toBe('')
  })

  it('reads a time however Site settings took it, as the calendar writes it', () => {
    expect(
      [
        '9:45 am',
        '11:00 AM',
        '6 pm',
        '6:30 p.m.',
        '6:30pm',
        '12 am',
        '12:15 pm',
        'noon',
        '18:30',
      ].map(clockTime),
    ).toEqual(['09:45', '11:00', '18:00', '18:30', '18:30', '00:00', '12:15', '12:00', '18:30'])
    for (const notATime of ['after supper', '13 pm', '9:75 am', '24:00', '', null]) {
      expect(clockTime(notATime), String(notATime)).toBeNull()
    }
  })

  it('points each row at its Site settings service’s title, day and time', () => {
    const keys = SITE_SERVICES.map(({ id }) =>
      calendarServiceOf({ id: 'row', name: null, service: id }, SITE_SERVICES),
    )
    expect(keys).toEqual(CALENDAR_KEYS)
    // Each is a key the site reads, and finds on the calendar as it is
    const calendar = keys.map((key) => parseServiceKey(key) as WeeklyService)
    expect(
      resolveServiceRows(
        keys.map((calendarService) => ({ calendarService })),
        calendar,
      ).map(({ status }) => status),
    ).toEqual(['found', 'found', 'found', 'found'])
  })

  it('takes the service’s name over the row’s own, and keeps a name of the service’s own', () => {
    const services = [
      { id: 'a1', name: 'Lord’s Day Worship', day: 'sunday', time: '10:30 am' },
      { id: 'b2', name: 'Youth Group', day: 'friday', time: '7 pm' },
    ]
    expect(
      calendarServiceOf({ id: 1, name: 'Sunday Morning Worship', service: 'a1' }, services),
    ).toBe('["Lord’s Day Worship",0,"10:30"]')
    expect(calendarServiceOf({ id: 2, name: null, service: 'b2' }, services)).toBe(
      '["Youth Group",5,"19:00"]',
    )
  })

  it('falls back to the row’s own name, with no day or time, when its service is gone', () => {
    expect(
      calendarServiceOf({ id: 1, name: 'Sunday Evening Worship', service: 'gone' }, SITE_SERVICES),
    ).toBe('["Evening Worship",null,null]')
    expect(calendarServiceOf({ id: 2, name: ' Prayer ', service: null }, SITE_SERVICES)).toBe(
      '["Prayer",null,null]',
    )
    // With neither, the admin asks for a service
    for (const name of [null, '', '  ']) {
      expect(calendarServiceOf({ id: 3, name, service: 'gone' }, SITE_SERVICES)).toBeNull()
    }
    // A time or day Site settings couldn't read is left out, and the title still finds it
    expect(
      calendarServiceOf({ id: 4, name: null, service: 'x' }, [
        { id: 'x', name: 'Prayer', day: 'someday', time: 'after supper' },
      ]),
    ).toBe('["Prayer",null,null]')
  })
})

// On the test's own database: SQLite here, or PostgreSQL in the Tests on PostgreSQL check. The code
// no longer has the columns the migration reads, so the tests add them back
// (../helpers/oldServiceColumns).
describe('the migration on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const quiet = { context: { disableRevalidate: true } }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('about-services-from-calendar'))
  })

  afterAll(async () => {
    await stop?.()
  })

  // The migration's database: PostgreSQL's as it is, SQLite's run through its own way of running
  // a statement, which gives the rows the same way
  const db = (): MigrateUpArgs['db'] => {
    const drizzle = payload.db.drizzle as unknown as {
      execute?: (query: unknown) => Promise<{ rows: unknown[] }>
      run: (query: unknown) => Promise<{ rows: unknown[] }>
    }
    if (payload.db.name === 'postgres') return drizzle as unknown as MigrateUpArgs['db']
    return { execute: (query: unknown) => drizzle.run(query) } as unknown as MigrateUpArgs['db']
  }

  const TABLES = ['about_page_services', '_about_page_v_version_services']

  /** Each row's calendar service, published and in the versions, in order */
  const keys = async () =>
    Object.fromEntries(
      await Promise.all(
        TABLES.map(async (table) => [
          table,
          (
            await db().execute(
              sql`SELECT "calendar_service" FROM ${sql.identifier(table)} ORDER BY "_parent_id", "_order"`,
            )
          ).rows.map((row) => (row as { calendar_service: string | null }).calendar_service),
        ]),
      ),
    )

  /** As before the migration: no row has a calendar service */
  async function unfill() {
    for (const table of TABLES) {
      await db().execute(sql`UPDATE ${sql.identifier(table)} SET "calendar_service" = NULL`)
    }
  }

  /** Sets every row's own name, published and in the versions, by its Site settings service */
  async function name(byService: Record<string, string | null>) {
    for (const table of TABLES) {
      for (const [service, typed] of Object.entries(byService)) {
        await db().execute(
          sql`UPDATE ${sql.identifier(table)} SET "name" = ${typed} WHERE "service" = ${service}`,
        )
      }
    }
  }

  const [school, morning, evening, wednesday] = SITE_SERVICES

  it('points every published and saved row at the calendar, from Site settings’ defaults while it was never saved', async () => {
    // Published, then a draft on top: both kinds of version
    await payload.updateGlobal({ slug: 'about-page', data: { _status: 'published' }, ...quiet })
    await payload.updateGlobal({
      slug: 'about-page',
      data: { hero: { heading: 'About Us' } },
      draft: true,
      ...quiet,
    })
    await addOldServiceColumns(db())
    await unfill()
    await fillCalendarServices(db())
    const result = await keys()
    expect(result.about_page_services).toEqual(CALENDAR_KEYS)
    // Every version has the four rows
    const versions = result._about_page_v_version_services as (string | null)[]
    expect(versions.length).toBeGreaterThanOrEqual(8)
    expect(versions.length % 4).toBe(0)
    for (let start = 0; start < versions.length; start += 4) {
      expect(versions.slice(start, start + 4)).toEqual(CALENDAR_KEYS)
    }
  })

  it('reads Site settings once it’s saved, keeps a row’s own name for a gone service, and leaves filled rows alone', async () => {
    const settings = await payload.updateGlobal({
      slug: 'site-settings',
      data: { phone: '(269) 468-3411' },
      ...quiet,
    })
    // Sunday School renamed and later, the evening service at "6 pm", and Wednesday's deleted
    await saveOldSiteServices(db(), settings.id, [
      { ...school, name: 'Bible Hour', time: '9:30 am' },
      morning,
      { ...evening, time: '6 pm' },
    ])
    await unfill()
    // Wednesday's row has a name of its own; the published morning row already points somewhere
    await name({ [wednesday.id]: 'Midweek Prayer' })
    await db().execute(
      sql`UPDATE "about_page_services" SET "calendar_service" = ${'["Lord’s Day Worship",0,"11:00"]'} WHERE "service" = ${morning.id}`,
    )
    await fillCalendarServices(db())
    const result = await keys()
    expect(result.about_page_services).toEqual([
      '["Bible Hour",0,"09:30"]',
      '["Lord’s Day Worship",0,"11:00"]',
      '["Evening Worship",0,"18:00"]',
      '["Midweek Prayer",null,null]',
    ])
    expect((result._about_page_v_version_services as unknown[]).slice(0, 4)).toEqual([
      '["Bible Hour",0,"09:30"]',
      '["Morning Worship",0,"11:00"]',
      '["Evening Worship",0,"18:00"]',
      '["Midweek Prayer",null,null]',
    ])
    // Running it again changes nothing
    await fillCalendarServices(db())
    expect(await keys()).toEqual(result)

    // A row with no name of its own whose service is gone is left for an editor to pick
    await unfill()
    await name({ [wednesday.id]: null })
    await fillCalendarServices(db())
    expect(((await keys()).about_page_services as unknown[])[3]).toBeNull()
  })

  // The columns themselves: PostgreSQL's own SQL, which the Tests on PostgreSQL check runs
  it.runIf(Boolean(process.env.TEST_DATABASE_URL))(
    'adds the column on the way up, filled in, and drops only it on the way down',
    async () => {
      const code = await pgSchema(db())
      const args = { db: db(), payload, req: {} as MigrateUpArgs['req'] }
      await down(args)
      const before = await pgSchema(db())
      expect(
        Object.keys(code)
          .filter((key) => !(key in before))
          .sort(),
      ).toEqual([
        'column _about_page_v_version_services.calendar_service',
        'column about_page_services.calendar_service',
      ])
      // The rows' Site settings services are still there, as the build before this one reads them
      expect(before['column about_page_services.service']).toBe('varchar')
      await up(args)
      expect(await pgSchema(db())).toEqual(code)
      expect((await keys()).about_page_services).toEqual([
        '["Bible Hour",0,"09:30"]',
        '["Morning Worship",0,"11:00"]',
        '["Evening Worship",0,"18:00"]',
        null,
      ])
    },
  )
})
