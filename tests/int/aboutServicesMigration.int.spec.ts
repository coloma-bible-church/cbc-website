// @vitest-environment node
import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  fillServices,
  matchServices,
} from '@/migrations/20261217_053325_about_services_from_settings'
import {
  addOldServiceColumns,
  OLD_SITE_SERVICES,
  saveOldSiteServices,
} from '../helpers/oldServiceColumns'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('the migration that links the About page’s services to Site settings', () => {
  const services = [
    { id: 'a1', name: 'Sunday School' },
    { id: 'b2', name: 'Sunday Morning Worship' },
    { id: 'c3', name: 'Sunday School' },
  ]

  it('matches each row to the first Site settings service of the same name, whatever its case or spaces', () => {
    expect(
      matchServices(
        [
          { id: 'row-1', name: 'Sunday School' },
          { id: 'row-2', name: '  sunday MORNING worship ' },
          // A version's rows have numbers for ids
          { id: 7, name: 'SUNDAY SCHOOL' },
        ],
        services,
      ),
    ).toEqual([
      { id: 'row-1', service: 'a1' },
      { id: 'row-2', service: 'b2' },
      { id: 7, service: 'a1' },
    ])
  })

  it('leaves a row with no match, or no name, for an editor to pick', () => {
    expect(
      matchServices(
        [
          { id: 'row-1', name: 'Sunday Evening Worship' },
          { id: 'row-2', name: 'Sunday' },
          { id: 'row-3', name: '' },
          { id: 'row-4', name: null },
        ],
        [...services, { id: 'd4', name: null }],
      ),
    ).toEqual([])
    expect(matchServices([{ id: 'row-1', name: 'Sunday School' }], [])).toEqual([])
  })
})

// It runs only on PostgreSQL, as the Tests on PostgreSQL check does (TEST_DATABASE_URL). The code
// no longer has the columns the migration reads, so the tests add them back
// (../helpers/oldServiceColumns).
describe.runIf(Boolean(process.env.TEST_DATABASE_URL))('the migration on PostgreSQL', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const db = () => payload.db.drizzle as unknown as MigrateUpArgs['db']
  const quiet = { context: { disableRevalidate: true } }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('about-services-migration'))
  })

  afterAll(async () => {
    await stop?.()
  })

  // Each row's name and service, published and in the versions
  const linked = async () =>
    Object.fromEntries(
      await Promise.all(
        ['about_page_services', '_about_page_v_version_services'].map(async (table) => [
          table,
          (
            await db().execute(
              sql`SELECT "name", "service" FROM ${sql.identifier(table)} ORDER BY "_parent_id", "_order"`,
            )
          ).rows.map(({ name, service }) => [name, service]),
        ]),
      ),
    )

  // As before the migration: no services, and two names as an editor might have left them
  async function unlink() {
    for (const table of ['about_page_services', '_about_page_v_version_services']) {
      await db().execute(sql`UPDATE ${sql.identifier(table)} SET "service" = NULL`)
    }
    await db().execute(
      sql`UPDATE "about_page_services" SET "name" = ' sunday SCHOOL ' WHERE "name" = 'Sunday School'`,
    )
    await db().execute(
      sql`UPDATE "about_page_services" SET "name" = 'Prayer' WHERE "name" LIKE 'Wednesday%'`,
    )
  }

  it('links each published and saved row by name, to the defaults while Site settings was never saved', async () => {
    await payload.updateGlobal({ slug: 'about-page', data: { _status: 'published' }, ...quiet })
    await addOldServiceColumns(db())
    await unlink()
    await fillServices(db())
    const [school, morning, evening, wednesday] = OLD_SITE_SERVICES.map(({ id }) => id)
    expect(await linked()).toEqual({
      about_page_services: [
        [' sunday SCHOOL ', school],
        ['Sunday Morning Worship', morning],
        ['Sunday Evening Worship', evening],
        ['Prayer', null],
      ],
      _about_page_v_version_services: [
        ['Sunday School', school],
        ['Sunday Morning Worship', morning],
        ['Sunday Evening Worship', evening],
        ['Wednesday Evening Bible Study and Prayer Meeting', wednesday],
      ],
    })
  })

  it('links to the saved services once Site settings is saved, and leaves linked rows alone', async () => {
    const settings = await payload.updateGlobal({
      slug: 'site-settings',
      data: { phone: '(269) 468-3411' },
      ...quiet,
    })
    const [school, prayer] = [
      { id: '6763a1f00000000000000001', name: 'Sunday School', day: 'sunday', time: '9:30 am' },
      { id: '6763a1f00000000000000002', name: 'Prayer', day: 'thursday', time: '7 pm' },
    ]
    await saveOldSiteServices(db(), settings.id, [school, prayer])
    await unlink()
    await db().execute(
      sql`UPDATE "_about_page_v_version_services" SET "service" = 'kept' WHERE "name" = 'Sunday School'`,
    )
    await fillServices(db())
    expect(await linked()).toEqual({
      about_page_services: [
        [' sunday SCHOOL ', school.id],
        ['Sunday Morning Worship', null],
        ['Sunday Evening Worship', null],
        ['Prayer', prayer.id],
      ],
      _about_page_v_version_services: [
        ['Sunday School', 'kept'],
        ['Sunday Morning Worship', null],
        ['Sunday Evening Worship', null],
        ['Wednesday Evening Bible Study and Prayer Meeting', null],
      ],
    })
  })
})
