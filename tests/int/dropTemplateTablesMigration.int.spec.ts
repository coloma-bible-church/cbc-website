// @vitest-environment node
import { readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { down, up } from '@/migrations/20261219_043229_drop_template_tables'
import { startTestPayload } from '../helpers/testPayload'

type Statement = Parameters<MigrateUpArgs['db']['execute']>[0]

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = readFileSync(
  path.join(root, 'src/migrations/20261219_043229_drop_template_tables.ts'),
  'utf8',
)

/** The tables the migration's up drops */
const dropped = [
  ...source
    .slice(0, source.indexOf('export async function down'))
    .matchAll(/DROP TABLE "([^"]+)"/g),
]
  .map(([, table]) => table)
  .sort()

// It runs only on PostgreSQL, as the Tests on PostgreSQL check does (TEST_DATABASE_URL). The test's
// database starts with the tables as the code makes them; the down turns it back into the database
// the migrations before it left, so the up runs on what production has.
describe.runIf(Boolean(process.env.TEST_DATABASE_URL))('drop_template_tables on PostgreSQL', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const db = () => payload.db.drizzle as unknown as MigrateUpArgs['db']
  const rows = async (statement: Statement) => (await db().execute(statement)).rows
  const id = async (statement: Statement) => Number((await rows(statement))[0].id)

  // Of Payload, the up uses only its logger
  const warn = vi.fn()
  const args = () => ({
    db: db(),
    payload: { logger: { warn } } as unknown as Payload,
    req: {} as MigrateUpArgs['req'],
  })

  /** Every column, index, constraint and enum in the database, each with its definition */
  async function schema(): Promise<Record<string, string>> {
    const found = await rows(sql`
      SELECT 'column ' || table_name || '.' || column_name AS "name",
        concat_ws(' ', udt_name, CASE WHEN is_nullable = 'NO' THEN 'NOT NULL' END,
          'DEFAULT ' || column_default) AS "definition"
      FROM information_schema.columns WHERE table_schema = 'public'
      UNION ALL
      SELECT 'index ' || indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
      UNION ALL
      SELECT 'constraint ' || conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid)
      FROM pg_constraint WHERE connamespace = 'public'::regnamespace
      UNION ALL
      SELECT 'enum ' || typname,
        (SELECT string_agg(enumlabel, ', ' ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = pg_type.oid)
      FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e'`)
    return Object.fromEntries(
      found.map(({ name, definition }) => [String(name), String(definition)]),
    )
  }

  const tables = (of: Record<string, string>) =>
    [
      ...new Set(
        Object.keys(of)
          .filter((key) => key.startsWith('column '))
          .map((key) => key.slice('column '.length).split('.')[0]),
      ),
    ].sort()

  let before: Record<string, string>
  // Each step changes dozens of tables at once
  const slow = 30_000

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('drop-template-tables'))
    before = await schema()
  })

  afterAll(async () => {
    await stop?.()
  })

  it(
    'has a down that puts back every table its up drops',
    async () => {
      expect(dropped).toHaveLength(47)
      await down(args())
      const now = await schema()
      expect(tables(now).filter((table) => !tables(before).includes(table))).toEqual(dropped)
    },
    slow,
  )

  it(
    'keeps editors’ links and the activity log, and removes locks on the template’s documents',
    async () => {
      // As production might have them: pages and a post, a Header and Footer whose links pages_blocks
      // left to a page or post (with no address), entries about the template's items, and locks
      const pages = Object.fromEntries(
        (
          await rows(sql`
          INSERT INTO "pages" ("title", "slug", "_status") VALUES
            ('Visit', 'visit', 'published'), ('Home', 'home', 'published'), ('Soon', 'soon', 'draft')
          RETURNING "id", "slug"`)
        ).map(({ id, slug }) => [String(slug), Number(id)]),
      )
      const post = await id(sql`
      INSERT INTO "posts" ("title", "slug", "_status") VALUES ('Hello', 'hello', 'published')
      RETURNING "id"`)

      await db().execute(sql`DELETE FROM "header"`)
      const header = await id(sql`INSERT INTO "header" DEFAULT VALUES RETURNING "id"`)
      await db().execute(sql`
      INSERT INTO "header_nav_items" ("_order", "_parent_id", "id", "link_type", "link_label", "link_url")
      VALUES
        (1, ${header}, 'h1', 'custom', 'Sermons', '/sermons'),
        (2, ${header}, 'h2', 'reference', 'Visit', NULL),
        (3, ${header}, 'h3', 'reference', 'Home', NULL)`)
      // A page published since pages_blocks ran, and the home page
      await db().execute(sql`
      INSERT INTO "header_rels" ("parent_id", "path", "pages_id") VALUES
        (${header}, 'navItems.1.link.reference', ${pages.visit}),
        (${header}, 'navItems.2.link.reference', ${pages.home})`)

      await db().execute(sql`DELETE FROM "footer"`)
      const footer = await id(sql`INSERT INTO "footer" DEFAULT VALUES RETURNING "id"`)
      await db().execute(sql`
      INSERT INTO "footer_nav_items" ("_order", "_parent_id", "id", "link_type", "link_label", "link_url")
      VALUES
        (1, ${footer}, 'f1', 'reference', 'Soon', NULL),
        (2, ${footer}, 'f2', 'reference', 'Hello', NULL),
        (3, ${footer}, 'f3', 'custom', 'Contact', '/contact')`)
      // A draft, and a post: neither has an address to give
      await db().execute(sql`
      INSERT INTO "footer_rels" ("parent_id", "path", "pages_id", "posts_id") VALUES
        (${footer}, 'navItems.0.link.reference', ${pages.soon}, NULL),
        (${footer}, 'navItems.1.link.reference', NULL, ${post})`)

      await db().execute(sql`
      INSERT INTO "activity" ("summary", "who", "action", "title", "item_type", "doc_id", "audience")
      VALUES
        ('A visitor submitted the form “Contact”', 'A visitor', 'submitted', 'Contact',
          'form-submissions', '1', 'admins'),
        ('Ann Lee created “Hello” (Post)', 'Ann Lee', 'created', 'Hello', 'posts', ${String(post)},
          'editors'),
        ('Ann Lee published “Visit” (Page)', 'Ann Lee', 'published', 'Visit', 'pages',
          ${String(pages.visit)}, 'editors')`)

      const postLock = await id(
        sql`INSERT INTO "payload_locked_documents" DEFAULT VALUES RETURNING "id"`,
      )
      const pageLock = await id(
        sql`INSERT INTO "payload_locked_documents" DEFAULT VALUES RETURNING "id"`,
      )
      await db().execute(sql`
      INSERT INTO "payload_locked_documents_rels" ("parent_id", "path", "posts_id")
      VALUES (${postLock}, 'document', ${post})`)
      await db().execute(sql`
      INSERT INTO "payload_locked_documents_rels" ("parent_id", "path", "pages_id")
      VALUES (${pageLock}, 'document', ${pages.visit})`)

      await up(args())

      expect(
        await rows(sql`
        SELECT "link_label" AS "label", "link_url" AS "url" FROM "header_nav_items" ORDER BY "_order"`),
      ).toEqual([
        { label: 'Sermons', url: '/sermons' },
        { label: 'Visit', url: '/visit' },
        { label: 'Home', url: '/' },
      ])
      expect(
        await rows(sql`
        SELECT "link_label" AS "label", "link_url" AS "url" FROM "footer_nav_items" ORDER BY "_order"`),
      ).toEqual([
        { label: 'Soon', url: null },
        { label: 'Hello', url: null },
        { label: 'Contact', url: '/contact' },
      ])
      // Every Header link has an address, so it's required; two of the old Footer links have none,
      // so that column stays optional, and the deploy's log says so
      expect(
        await rows(sql`
        SELECT table_name AS "table", is_nullable AS "nullable" FROM information_schema.columns
        WHERE table_schema = 'public' AND column_name = 'link_url'
          AND table_name IN ('header_nav_items', 'footer_nav_items')
        ORDER BY table_name`),
      ).toEqual([
        { table: 'footer_nav_items', nullable: 'YES' },
        { table: 'header_nav_items', nullable: 'NO' },
      ])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0][0]).toBe(
        'Links with no address in the old Footer links: 2. The site no longer reads those, so nothing needs doing.',
      )

      // Every entry stays, with a kind and an action the site still has
      expect(
        await rows(
          sql`SELECT "action", "item_type" AS "kind", "summary" FROM "activity" ORDER BY "id"`,
        ),
      ).toEqual([
        { action: 'created', kind: null, summary: 'A visitor submitted the form “Contact”' },
        { action: 'created', kind: null, summary: 'Ann Lee created “Hello” (Post)' },
        { action: 'published', kind: 'pages', summary: 'Ann Lee published “Visit” (Page)' },
      ])

      // Only the lock on the post goes
      expect(await rows(sql`SELECT "id" FROM "payload_locked_documents"`)).toEqual([
        { id: pageLock },
      ])
      expect(
        await rows(sql`SELECT "parent_id", "pages_id" FROM "payload_locked_documents_rels"`),
      ).toEqual([{ parent_id: pageLock, pages_id: pages.visit }])
    },
    slow,
  )

  it('leaves the tables exactly as the code makes them', async () => {
    // But for the Footer's links, whose addresses stay optional while two have none
    expect(await schema()).toEqual({
      ...before,
      'column footer_nav_items.link_url': 'varchar',
    })
  })

  it('leaves the site able to read what it kept', async () => {
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect(header.navItems?.map(({ link }) => link.url)).toEqual(['/sermons', '/visit', '/'])
    const footer = await payload.findGlobal({ slug: 'footer', depth: 0 })
    expect(footer.navItems?.map(({ link }) => link.url ?? null)).toEqual([null, null, '/contact'])
    const { docs } = await payload.find({ collection: 'activity', depth: 0, sort: 'id' })
    expect(docs.map(({ action, itemType }) => [action, itemType ?? null])).toEqual([
      ['created', null],
      ['created', null],
      ['published', 'pages'],
    ])
  })
})
