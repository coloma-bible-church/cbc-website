// @vitest-environment node
import { type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload, SelectField } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  down,
  dropEditorRole,
  FORGET_FOOTER,
  up,
} from '@/migrations/20261219_165847_drop_unused_data'
import type { User } from '@/payload-types'
import { pgSchema, tablesOf } from '../helpers/pgSchema'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Starting Payload, and on PostgreSQL each step changes several tables
vi.setConfig({ testTimeout: 60_000 })

const onPostgres = Boolean(process.env.TEST_DATABASE_URL)
const quiet = { context: { disableRevalidate: true } }

let payload: Payload
let stop: () => Promise<void>
const db = () => payload.db.drizzle as unknown as MigrateUpArgs['db']
const args = () => ({ db: db(), payload, req: {} as MigrateUpArgs['req'] })

/** Runs one statement, on either database */
async function run(text: string) {
  if (payload.db.name === 'postgres') {
    const { sql } = await import('@payloadcms/db-postgres')
    await db().execute(sql.raw(text))
  } else {
    const { sql } = await import('@payloadcms/db-sqlite')
    await (payload.db.drizzle as unknown as { run: (q: unknown) => Promise<unknown> }).run(
      sql.raw(text),
    )
  }
}

async function rows(text: string): Promise<Record<string, unknown>[]> {
  if (payload.db.name === 'postgres') {
    const { sql } = await import('@payloadcms/db-postgres')
    return (await db().execute(sql.raw(text))).rows
  }
  const { sql } = await import('@payloadcms/db-sqlite')
  return (
    payload.db.drizzle as unknown as { all: (q: unknown) => Promise<Record<string, unknown>[]> }
  ).all(sql.raw(text))
}

/**
 * The migration's up. On PostgreSQL all of it; on SQLite, whose tables the tests make from the
 * code, only what it does to the rows (the rest is PostgreSQL's own SQL)
 */
async function migrate() {
  if (payload.db.name === 'postgres') return up(args())
  for (const statement of [...dropEditorRole(), ...FORGET_FOOTER]) await run(statement)
}

// The tables as the code makes them, before the down below
let code: Record<string, string> = {}

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('drop-unused-data'))
  if (onPostgres) {
    code = await pgSchema(db())
    // As the migrations before this one left the database: Editor, the Footer's tables, and the
    // About services' old column
    await down(args())
  } else {
    for (const table of ['about_page_services', '_about_page_v_version_services']) {
      await run(`ALTER TABLE "${table}" ADD COLUMN "time" text`)
    }
  }
})

afterAll(async () => {
  await stop?.()
})

describe('drop_unused_data', () => {
  it('gives accounts with the old Editor role the roles it became, then takes it away, and forgets the Footer', async () => {
    // As accounts might be: an editor the earlier migration missed, an admin who's also one, one
    // with Sermons already, one as editors_keep_their_access left them, and others
    const before: Record<string, string[]> = {
      'd-editor@example.test': ['editor'],
      'd-admin-editor@example.test': ['admin', 'editor'],
      'd-partly@example.test': ['editor', 'sermons'],
      'd-kept@example.test': ['editor', 'pages', 'sermons', 'office'],
      'd-admin@example.test': ['admin'],
      'd-none@example.test': [],
    }
    const ids: Record<string, number> = {}
    for (const [email, roles] of Object.entries(before)) {
      const user = await payload.create({
        collection: 'users',
        data: { email, name: 'Migrated', password: 'test-password-1' },
      })
      await payload.db.updateOne({
        collection: 'users',
        id: user.id,
        data: { roles: roles as User['roles'] },
      })
      ids[email] = user.id
    }

    // The log's entries about the Footer and the Header, and someone working on each
    await run(`
      INSERT INTO "activity" ("summary", "who", "action", "title", "item_type", "audience") VALUES
        ('Ann Lee updated the Footer', 'Ann Lee', 'updated', 'Footer', 'footer', 'editors'),
        ('Ann Lee updated the Header', 'Ann Lee', 'updated', 'Header', 'header', 'editors')`)
    await run(
      `INSERT INTO "payload_locked_documents" ("global_slug") VALUES ('footer'), ('header')`,
    )

    await migrate()

    const stored = Object.fromEntries(
      await Promise.all(
        Object.entries(ids).map(async ([email, id]) => [
          email,
          (await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: id } } }))
            ?.roles ?? [],
        ]),
      ),
    )
    expect(stored).toEqual({
      'd-editor@example.test': ['pages', 'sermons', 'office'],
      'd-admin-editor@example.test': ['admin', 'pages', 'sermons', 'office'],
      'd-partly@example.test': ['sermons', 'pages', 'office'],
      'd-kept@example.test': ['pages', 'sermons', 'office'],
      'd-admin@example.test': ['admin'],
      'd-none@example.test': [],
    })
    // As text: PostgreSQL's type for a role no longer takes 'editor' at all
    expect(
      await rows(`SELECT "value" FROM "users_roles" WHERE CAST("value" AS text) = 'editor'`),
    ).toEqual([])

    // Kept, with no kind of item: its words still say what it was about
    expect(
      await rows(
        `SELECT "summary", "item_type" AS "kind" FROM "activity" WHERE "who" = 'Ann Lee' ORDER BY "id"`,
      ),
    ).toEqual([
      { summary: 'Ann Lee updated the Footer', kind: null },
      { summary: 'Ann Lee updated the Header', kind: 'header' },
    ])
    expect(await rows(`SELECT "global_slug" AS "slug" FROM "payload_locked_documents"`)).toEqual([
      { slug: 'header' },
    ])
  })

  it('leaves the About page readable and savable while its services’ old column is still there', async () => {
    await payload.updateGlobal({ slug: 'about-page', data: { _status: 'published' }, ...quiet })
    await run(`UPDATE "about_page_services" SET "time" = '9:45 am'`)
    const about = await payload.findGlobal({ slug: 'about-page' })
    expect(about.services.length).toBeGreaterThan(0)
    expect(about.services[0]).not.toHaveProperty('time')
    const saved = await payload.updateGlobal({
      slug: 'about-page',
      data: { hero: { ...about.hero, heading: 'About Us' }, _status: 'published' },
      ...quiet,
    })
    expect(saved.hero.heading).toBe('About Us')
    expect(saved.services).toHaveLength(about.services.length)
  })

  it('leaves the site no Editor role, no Footer global and no Footer kind of item in the log', () => {
    const roles = payload.collections.users.config.fields.find(
      (field) => 'name' in field && field.name === 'roles',
    ) as SelectField
    expect(
      roles.options.map((option) => (typeof option === 'string' ? option : option.value)),
    ).toEqual(['admin', 'pages', 'sermons', 'office', 'reviewer'])
    expect(roles.filterOptions).toBeUndefined()
    expect(payload.config.globals.map(({ slug }) => slug)).not.toContain('footer')
    const kinds = payload.collections.activity.config.fields.find(
      (field) => 'name' in field && field.name === 'itemType',
    ) as SelectField
    const values = kinds.options.map((option) =>
      typeof option === 'string' ? option : option.value,
    )
    expect(values).toContain('header')
    expect(values).not.toContain('footer')
  })
})

// The rest is PostgreSQL's own SQL, which the Tests on PostgreSQL check runs (TEST_DATABASE_URL)
describe.runIf(onPostgres)('drop_unused_data on PostgreSQL', () => {
  it('drops the Footer’s tables and the Editor option, and leaves the rest as the code makes it, but for what a later release drops', async () => {
    expect(await pgSchema(db())).toEqual({
      ...code,
      // Still read by the build before this one, while a deploy runs
      'column about_page_services.time': 'varchar',
      'column _about_page_v_version_services.time': 'varchar',
      'enum enum_activity_item_type': code['enum enum_activity_item_type'].replace(
        'header, site-settings',
        'header, footer, site-settings',
      ),
    })
    expect(code['enum enum_users_roles']).toBe('admin, pages, sermons, office, reviewer')
  })

  it('has a down that puts back the Footer’s tables and the Editor option, and an up that runs again', async () => {
    await down(args())
    const restored = await pgSchema(db())
    expect(tablesOf(restored).filter((table) => !tablesOf(code).includes(table))).toEqual([
      'footer',
      'footer_nav_items',
    ])
    expect(restored['enum enum_users_roles']).toBe(
      'admin, pages, sermons, office, reviewer, editor',
    )
    await up(args())
    expect(tablesOf(await pgSchema(db()))).toEqual(tablesOf(code))
  })
})
