// @vitest-environment node
import { readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { down, up } from '@/migrations/20261219_232234_drop_leftover_columns'
import { pgSchema } from '../helpers/pgSchema'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Starting Payload, and on PostgreSQL each step changes several tables
vi.setConfig({ testTimeout: 60_000 })

const migrations = fileURLToPath(new URL('../../src/migrations/', import.meta.url))
const NAME = '20261219_232234_drop_leftover_columns'
const BEFORE = '20261219_221957_retire_site_service_times'

type Snapshot = {
  id: string
  prevId: string
  tables: Record<string, { columns: Record<string, unknown> }>
  enums: Record<string, { values: string[] }>
}
const snapshot = (name: string) =>
  JSON.parse(readFileSync(path.join(migrations, `${name}.json`), 'utf8')) as Snapshot

/** A snapshot but for its id and prevId, which every migration's has new */
const shapeOf = (name: string) => {
  const { id: _id, prevId: _prevId, ...shape } = snapshot(name)
  return shape
}

/** The kinds of item the up makes the activity log's type with, from its SQL */
function kindsMadeByUp(): string[] {
  const source = readFileSync(path.join(migrations, `${NAME}.ts`), 'utf8')
  const list = /CREATE TYPE "public"\."enum_activity_item_type" AS ENUM\(([^)]*)\)/.exec(
    source.slice(
      source.indexOf('export async function up'),
      source.indexOf('export async function down'),
    ),
  )?.[1]
  if (list === undefined) throw new Error('The up makes no enum_activity_item_type')
  return [...list.matchAll(/'([^']+)'/g)].map(([, kind]) => kind)
}

describe('drop_leftover_columns', () => {
  it('leaves the snapshot the code is compared with as the one before', () => {
    expect(shapeOf(NAME)).toEqual(shapeOf(BEFORE))
  })

  it('drops nothing the code still has', () => {
    const { tables, enums } = snapshot(NAME)
    for (const table of ['about_page_services', '_about_page_v_version_services']) {
      for (const column of ['time', 'service', 'name']) {
        expect(tables[`public.${table}`].columns).not.toHaveProperty(column)
      }
    }
    expect(tables).not.toHaveProperty(['public.site_settings_service_times'])
    expect(enums).not.toHaveProperty(['public.enum_site_settings_service_times_day'])
    // The activity log's kinds of item come back as the code has them, without 'footer'
    expect(kindsMadeByUp()).toEqual(enums['public.enum_activity_item_type'].values)
    expect(kindsMadeByUp()).not.toContain('footer')
  })
})

// The rest is PostgreSQL's own SQL, which the Tests on PostgreSQL check runs (TEST_DATABASE_URL).
// The test's database starts with the tables as the code makes them, which never had what the up
// drops; the down then makes the database production has before it.
describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  'drop_leftover_columns on PostgreSQL',
  () => {
    let payload: Payload
    let stop: () => Promise<void>
    const quiet = { context: { disableRevalidate: true } }
    const db = () => payload.db.drizzle as unknown as MigrateUpArgs['db']
    const args = () => ({ db: db(), payload, req: {} as MigrateUpArgs['req'] })
    type Statement = Parameters<MigrateUpArgs['db']['execute']>[0]
    const rows = async (statement: Statement) => (await db().execute(statement)).rows

    // The tables as the code makes them
    let code: Record<string, string>

    beforeAll(async () => {
      ;({ payload, stop } = await startTestPayload('drop-leftover-columns'))
      code = await pgSchema(db())
    })

    afterAll(async () => {
      await stop?.()
    })

    // The log's entries this test writes (Payload adds its own as the test saves)
    const logKinds = async () =>
      rows(
        sql`SELECT "summary", "item_type" AS "kind" FROM "activity" WHERE "who" = 'Ann Lee' ORDER BY "id"`,
      )

    it('changes nothing on a database that never had them, the log’s entries included', async () => {
      await db().execute(sql`
      INSERT INTO "activity" ("summary", "who", "action", "title", "item_type", "audience") VALUES
        ('Ann Lee updated the Header', 'Ann Lee', 'updated', 'Header', 'header', 'editors'),
        ('Ann Lee updated an old item', 'Ann Lee', 'updated', 'Old', NULL, 'editors')`)
      await up(args())
      expect(await pgSchema(db())).toEqual(code)
      expect(await logKinds()).toEqual([
        { summary: 'Ann Lee updated the Header', kind: 'header' },
        { summary: 'Ann Lee updated an old item', kind: null },
      ])
    })

    it('has a down that puts back each of them as production had it', async () => {
      await down(args())
      const restored = await pgSchema(db())
      expect(
        Object.fromEntries(Object.entries(restored).filter(([key]) => !(key in code))),
      ).toEqual({
        'column about_page_services.time': 'varchar',
        'column about_page_services.service': 'varchar',
        'column about_page_services.name': 'varchar',
        'column _about_page_v_version_services.time': 'varchar',
        'column _about_page_v_version_services.service': 'varchar',
        'column _about_page_v_version_services.name': 'varchar',
        'column site_settings_service_times._order': 'int4 NOT NULL',
        'column site_settings_service_times._parent_id': 'int4 NOT NULL',
        'column site_settings_service_times.id': 'varchar NOT NULL',
        'column site_settings_service_times.name': 'varchar NOT NULL',
        'column site_settings_service_times.short_name': 'varchar',
        'column site_settings_service_times.day':
          "enum_site_settings_service_times_day NOT NULL DEFAULT 'sunday'::enum_site_settings_service_times_day",
        'column site_settings_service_times.time': 'varchar NOT NULL',
        'index site_settings_service_times_pkey':
          'CREATE UNIQUE INDEX site_settings_service_times_pkey ON public.site_settings_service_times USING btree (id)',
        'index site_settings_service_times_order_idx':
          'CREATE INDEX site_settings_service_times_order_idx ON public.site_settings_service_times USING btree (_order)',
        'index site_settings_service_times_parent_id_idx':
          'CREATE INDEX site_settings_service_times_parent_id_idx ON public.site_settings_service_times USING btree (_parent_id)',
        'constraint site_settings_service_times.site_settings_service_times_pkey':
          'PRIMARY KEY (id)',
        'constraint site_settings_service_times.site_settings_service_times_parent_id_fk':
          'FOREIGN KEY (_parent_id) REFERENCES site_settings(id) ON DELETE CASCADE',
        'enum enum_site_settings_service_times_day':
          'sunday, monday, tuesday, wednesday, thursday, friday, saturday',
      })
      // And 'footer' among the log's kinds, where production has it
      expect(
        Object.keys(code).filter((key) => key in restored && restored[key] !== code[key]),
      ).toEqual(['enum enum_activity_item_type'])
      expect(restored['enum enum_activity_item_type']).toBe(
        code['enum enum_activity_item_type'].replace(
          'header, site-settings',
          'header, footer, site-settings',
        ),
      )
    })

    it('drops each of them, with what they held, and first takes footer off any log entry', async () => {
      // As production might have them: About rows with their old time, service and name, published
      // and in a version, Site settings' old service times, and an entry about the Footer
      await payload.updateGlobal({ slug: 'about-page', data: { _status: 'published' }, ...quiet })
      for (const table of ['about_page_services', '_about_page_v_version_services']) {
        await db().execute(
          sql`UPDATE ${sql.identifier(table)} SET "time" = '9:45 am', "service" = 'sunday-school', "name" = 'Sunday School'`,
        )
      }
      const settings = await payload.updateGlobal({
        slug: 'site-settings',
        data: { phone: '(269) 468-3411' },
        ...quiet,
      })
      await db().execute(sql`
      INSERT INTO "site_settings_service_times" ("_order", "_parent_id", "id", "name", "short_name", "day", "time")
      VALUES
        (1, ${settings.id}, 'sunday-school', 'Sunday School', NULL, 'sunday', '9:45 am'),
        (2, ${settings.id}, 'wednesday-evening', 'Bible Study', 'Bible Study', 'wednesday', '6:30 pm')`)
      await db().execute(sql`
      INSERT INTO "activity" ("summary", "who", "action", "title", "item_type", "audience") VALUES
        ('Ann Lee updated the Footer', 'Ann Lee', 'updated', 'Footer', 'footer', 'editors')`)

      await up(args())

      expect(await pgSchema(db())).toEqual(code)
      // Kept, with no kind of item: its words still say what it was about
      expect(await logKinds()).toEqual([
        { summary: 'Ann Lee updated the Header', kind: 'header' },
        { summary: 'Ann Lee updated an old item', kind: null },
        { summary: 'Ann Lee updated the Footer', kind: null },
      ])
    })

    it('leaves the site able to read and save what it kept', async () => {
      const about = await payload.findGlobal({ slug: 'about-page' })
      expect(about.services.length).toBeGreaterThan(0)
      const saved = await payload.updateGlobal({
        slug: 'about-page',
        data: { hero: { ...about.hero, heading: 'About Us' }, _status: 'published' },
        ...quiet,
      })
      expect(saved.services).toHaveLength(about.services.length)
      expect((await payload.findGlobal({ slug: 'site-settings' })).phone).toBe('(269) 468-3411')
      const { docs } = await payload.find({
        collection: 'activity',
        where: { who: { equals: 'Ann Lee' } },
        depth: 0,
        sort: 'id',
      })
      expect(docs.map(({ itemType }) => itemType ?? null)).toEqual(['header', null, null])
    })

    it('runs again without harm', async () => {
      await up(args())
      expect(await pgSchema(db())).toEqual(code)
    })
  },
)
