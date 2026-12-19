// @vitest-environment node
import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { toAboutContent, withAboutDefaults } from '@/AboutPage/data'
import {
  down,
  emptyServiceNames,
  namesToEmpty,
  up,
} from '@/migrations/20261219_132856_about_service_names'
import { DEFAULT_SERVICE_TIMES } from '@/SiteSettings/format'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('the migration that empties About service names Site settings already gives', () => {
  const services = [
    { id: 'a1', name: 'Sunday School' },
    { id: 'b2', name: 'Lord’s Day Worship' },
    { id: 'c3', name: null },
  ]

  it('empties a row’s name that is its own service’s, whatever its case or spaces', () => {
    expect(
      namesToEmpty(
        [
          { id: 'row-1', name: 'Sunday School', service: 'a1' },
          { id: 'row-2', name: '  sunday SCHOOL ', service: 'a1' },
          // A version's rows have numbers for ids
          { id: 7, name: 'LORD’S DAY WORSHIP', service: 'b2' },
        ],
        services,
      ),
    ).toEqual(['row-1', 'row-2', 7])
  })

  it('keeps a name of the row’s own, another service’s, or one whose service is gone', () => {
    expect(
      namesToEmpty(
        [
          // Its own name for the service
          { id: 'row-1', name: 'Sunday Morning Worship', service: 'b2' },
          // Another service's name: still the row's own
          { id: 'row-2', name: 'Sunday School', service: 'b2' },
          // Its service is gone from Site settings, so the page shows the row's name or nothing
          { id: 'row-3', name: 'Sunday School', service: 'gone' },
          // No service, or a service with no name
          { id: 'row-4', name: 'Sunday School', service: null },
          { id: 'row-5', name: '', service: 'c3' },
          // Nothing to empty
          { id: 'row-6', name: null, service: 'a1' },
          { id: 'row-7', name: '  ', service: 'a1' },
        ],
        services,
      ),
    ).toEqual([])
  })

  it('changes nothing on the way down: the page already shows the names from Site settings', async () => {
    const execute = vi.fn()
    await down({ db: { execute } } as never)
    expect(execute).not.toHaveBeenCalled()
  })
})

// On the test's own database: SQLite here, or PostgreSQL in the Tests on PostgreSQL check
describe('the migration on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const quiet = { context: { disableRevalidate: true } }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('about-service-names-migration'))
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

  /** Each row's name, published and in the versions, in order */
  const names = async () =>
    Object.fromEntries(
      await Promise.all(
        TABLES.map(async (table) => [
          table,
          (
            await db().execute(
              sql`SELECT "name" FROM ${sql.identifier(table)} ORDER BY "_parent_id", "_order"`,
            )
          ).rows.map((row) => (row as { name: string | null }).name),
        ]),
      ),
    )

  /** Sets every row's name, published and in the versions, as an editor might have left them */
  async function name(byService: Record<string, string>) {
    for (const table of TABLES) {
      for (const [service, typed] of Object.entries(byService)) {
        await db().execute(
          sql`UPDATE ${sql.identifier(table)} SET "name" = ${typed} WHERE "service" = ${service}`,
        )
      }
    }
  }

  const [school, morning, evening, wednesday] = DEFAULT_SERVICE_TIMES

  it('empties the names Site settings’ defaults give, while it was never saved', async () => {
    // Published, then a draft on top: both kinds of version
    await payload.updateGlobal({ slug: 'about-page', data: { _status: 'published' }, ...quiet })
    await payload.updateGlobal({
      slug: 'about-page',
      data: { hero: { heading: 'About Us' } },
      draft: true,
      ...quiet,
    })
    await name({
      [school.id]: ' sunday SCHOOL ',
      [morning.id]: morning.name,
      [evening.id]: evening.name,
      [wednesday.id]: 'Prayer Meeting',
    })
    await up({ db: db(), payload, req: {} as MigrateUpArgs['req'] })
    const left = [null, null, null, 'Prayer Meeting']
    const result = await names()
    expect(result.about_page_services).toEqual(left)
    // Every version has the four rows
    const versions = result._about_page_v_version_services as (string | null)[]
    expect(versions.length).toBeGreaterThanOrEqual(8)
    expect(versions.length % 4).toBe(0)
    for (let start = 0; start < versions.length; start += 4) {
      expect(versions.slice(start, start + 4)).toEqual(left)
    }
  })

  it('compares with the saved services once Site settings is saved, and a rename there follows', async () => {
    await payload.updateGlobal({
      slug: 'site-settings',
      data: {
        // The morning service renamed; Wednesday's taken out
        serviceTimes: [
          { id: school.id, name: school.name, day: 'sunday', time: '9:45 am' },
          { id: morning.id, name: 'Lord’s Day Worship', day: 'sunday', time: '11:00 am' },
          { id: evening.id, name: evening.name, day: 'sunday', time: '6:00 pm' },
        ],
      },
      ...quiet,
    })
    await name({
      [school.id]: school.name,
      [morning.id]: morning.name,
      [evening.id]: 'SUNDAY EVENING WORSHIP',
      [wednesday.id]: wednesday.name,
    })
    await emptyServiceNames(db())
    // The morning row's name is now its own (it differs from Site settings'), and Wednesday's
    // service is gone, so its name is all the page has
    const left = [null, morning.name, null, wednesday.name]
    const result = await names()
    expect(result.about_page_services).toEqual(left)
    expect((result._about_page_v_version_services as unknown[]).slice(0, 4)).toEqual(left)
    // Running it again changes nothing
    await emptyServiceNames(db())
    expect(await names()).toEqual(result)

    // The page shows Site settings' names for the emptied rows, so renaming one there renames it
    // on the page
    await payload.updateGlobal({
      slug: 'site-settings',
      data: {
        serviceTimes: [
          { id: school.id, name: 'Bible School', day: 'sunday', time: '9:45 am' },
          { id: morning.id, name: 'Lord’s Day Worship', day: 'sunday', time: '11:00 am' },
          { id: evening.id, name: 'Evening Worship', day: 'sunday', time: '6:00 pm' },
        ],
      },
      ...quiet,
    })
    const content = toAboutContent({
      about: withAboutDefaults(await payload.findGlobal({ slug: 'about-page' })),
      settings: await payload.findGlobal({ slug: 'site-settings' }),
      photos: { hero: { alt: '' }, services: [{ alt: '' }] },
    })
    expect(content.services.map((service) => service.name)).toEqual([
      'Bible School',
      morning.name,
      'Evening Worship',
      wednesday.name,
    ])
  })
})
