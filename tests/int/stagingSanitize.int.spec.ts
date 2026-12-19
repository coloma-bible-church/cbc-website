// @vitest-environment node
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import type { Payload } from 'payload'
import { fileURLToPath } from 'url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

const root = fileURLToPath(new URL('../../', import.meta.url))
const sql = readFileSync(path.join(root, 'scripts/staging-sanitize.sql'), 'utf8')

/**
 * The tables the database has once every migration has run: those the migrations' up functions
 * make, less those they drop. Not the newest migration's snapshot, which is what the code reads:
 * a migration that only adds, leaving the drops to a later one (docs/OPERATIONS.md, "Changing the
 * database's tables"), leaves tables in the database that the snapshot no longer has.
 */
function migrationTables(): string[] {
  const dir = path.join(root, 'src/migrations')
  const tables = new Set<string>()
  for (const file of readdirSync(dir)
    .filter((name) => /^\d{8}_\d{6}_.*\.ts$/.test(name))
    .sort()) {
    const source = readFileSync(path.join(dir, file), 'utf8')
    const up = source.slice(
      source.indexOf('export async function up'),
      source.indexOf('export async function down'),
    )
    for (const [, verb, table] of up.matchAll(
      /(CREATE|DROP) TABLE (?:IF (?:NOT )?EXISTS )?(?:"public"\.)?"([^"]+)"/g,
    )) {
      if (verb === 'CREATE') tables.add(table)
      else tables.delete(table)
    }
  }
  return [...tables].sort()
}

/** The tables the newest migration's snapshot says the code reads */
function snapshotTables(): string[] {
  const dir = path.join(root, 'src/migrations')
  const newest = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .at(-1)!
  const snapshot = JSON.parse(readFileSync(path.join(dir, newest), 'utf8')) as {
    tables: Record<string, { name: string }>
  }
  return Object.values(snapshot.tables).map((table) => table.name)
}

/**
 * Every column the migrations' snapshots have ever given accounts (users). The database can still
 * have one the newest snapshot has dropped: migrations only add, and a later one drops.
 */
function accountColumns(): string[] {
  const dir = path.join(root, 'src/migrations')
  const columns = new Set<string>()
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const snapshot = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as {
      tables: Record<string, { name: string; columns: Record<string, { name: string }> }>
    }
    for (const table of Object.values(snapshot.tables)) {
      if (table.name !== 'users') continue
      for (const column of Object.values(table.columns)) columns.add(column.name)
    }
  }
  return [...columns].sort()
}

// What every account's password hash and salt become, as an SQL string
const NO_PASSWORD = "'staging: no password'"

/** The script's update of every account, as SQL */
const accountUpdateSQL = () => {
  const statement = /\bupdate users set\b[^;]*;/.exec(sql)?.[0]
  if (!statement) throw new Error('No update of users in staging-sanitize.sql')
  return statement
}

/** What the script's update of every account sets each column to: `{ column: 'SQL value' }` */
function accountUpdate(): Record<string, string> {
  const assignments = accountUpdateSQL()
    .replace(/^update users set\s+/, '')
    .replace(/;$/, '')
    .split(/,\s*/)
  return Object.fromEntries(assignments.map((assignment) => assignment.trim().split(/\s*=\s*/)))
}

/** One of the script's lists: `<name> constant text[] := array[ 'a', 'b' ];` */
function list(name: string): string[] {
  const body = new RegExp(`\\b${name} constant text\\[\\] := array\\[([^\\]]*)\\]`).exec(sql)?.[1]
  if (body === undefined) throw new Error(`No ${name} list in staging-sanitize.sql`)
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1])
}

describe('scripts/staging-sanitize.sql', () => {
  const emptied = list('emptied')
  const kept = list('kept')

  it('sorts every table the migrations make as emptied or kept, and nothing else', () => {
    // A new collection fails here until someone decides whether its rows hold people's details
    expect([...emptied, ...kept].sort()).toEqual(migrationTables())
    expect(emptied.filter((table) => kept.includes(table))).toEqual([])
  })

  it('reads the migrations’ tables right: every one the code reads is among them', () => {
    expect(migrationTables()).toEqual(expect.arrayContaining(snapshotTables()))
  })

  it('keeps its lists sorted, so they’re easy to check', () => {
    expect(emptied).toEqual([...emptied].sort())
    expect(kept).toEqual([...kept].sort())
  })

  it('deletes the rows of every table it says it empties, and checks they’re gone', () => {
    // From the list itself, skipping only a table the dump doesn't have yet
    const eachEmptied = String.raw`foreach t in array emptied loop\s+if to_regclass\(format\('public\.%I', t\)\) is not null then\s+`
    expect(sql).toMatch(
      new RegExp(eachEmptied + String.raw`execute format\('delete from public\.%I', t\);`),
    )
    expect(sql).toMatch(
      new RegExp(
        eachEmptied +
          String.raw`execute format\('select count\(\*\) from public\.%I', t\) into left_over;`,
      ),
    )
    // Nothing else is deleted
    expect([...sql.matchAll(/delete from (?!public\.%I)/gi)]).toEqual([])
  })

  it('stops at a table or an account column it doesn’t know before it changes anything', () => {
    for (const unknown of [
      sql.indexOf("doesn''t know the table(s)"),
      sql.indexOf("doesn''t know the account column(s)"),
    ]) {
      expect(unknown).toBeGreaterThan(-1)
      expect(unknown).toBeLessThan(sql.indexOf("execute format('delete from"))
      expect(unknown).toBeLessThan(sql.indexOf('update users set'))
      expect(unknown).toBeLessThan(sql.indexOf('update forms_emails'))
    }
  })

  it('sorts every column accounts have ever had as kept or changed, and changes those it says', () => {
    const accountKept = list('account_kept')
    const accountChanged = list('account_changed')
    expect(accountKept).toEqual([...accountKept].sort())
    expect(accountChanged).toEqual([...accountChanged].sort())
    expect(accountKept.filter((column) => accountChanged.includes(column))).toEqual([])
    // Any migration's: a column the code no longer reads stays until a later migration drops it
    expect([...accountKept, ...accountChanged]).toEqual(expect.arrayContaining(accountColumns()))
    // Nothing that signs in is kept
    expect(accountKept).toEqual(['created_at', 'email', 'id', 'name', 'updated_at'])
    expect(Object.keys(accountUpdate()).sort()).toEqual(accountChanged)
  })

  it('takes out sessions, visitors’ submissions, the activity log and voiceprints', () => {
    for (const table of [
      'users_sessions',
      'activity',
      'form_submissions',
      'form_submissions_submission_data',
      'messages',
      'voiceprints',
      'groupme_posts',
      'payload_preferences',
    ]) {
      expect(emptied).toContain(table)
    }
    // And no staff address stays among forms' recipients, or where the Contact page's messages go
    expect(sql).toMatch(/update forms_emails\s+set\s+email_to = /)
    expect(sql).toMatch(
      /update site_settings set contact_form_recipient = \$1' using 'forms@staging\.example\.test'/,
    )
  })

  it('keeps a Reply-To or From only if it has no address outside its placeholders', () => {
    // A value such as "{{email}}, office@…" or "{{name}}" <office@…> has one of its own
    const outside = (column: string) => `regexp_replace(${column}, '\\{\\{[^}]*\\}\\}', '', 'g')`
    for (const column of ['reply_to', 'email_from']) {
      expect(sql).toContain(`when ${column} like '%{{%}}%' and ${outside(column)} not like '%@%'`)
      // And the check at the end counts any that's left
      expect(sql).toContain(`or ${outside(`coalesce(${column}, '')`)} like '%@%'`)
    }
  })

  it('keeps accounts’ names, emails and roles, with a password no one can sign in with', () => {
    expect(kept).toEqual(expect.arrayContaining(['users', 'users_roles']))
    expect(accountUpdate()).toEqual({
      hash: NO_PASSWORD,
      salt: NO_PASSWORD,
      reset_password_token: 'null',
      reset_password_expiration: 'null',
      reset_password_requested_at: 'null',
      login_attempts: '0',
      lock_until: 'null',
    })
    // And the check at the end counts any account that still has one
    expect(sql).toContain(
      `where hash is distinct from ${NO_PASSWORD} or salt is distinct from ${NO_PASSWORD}`,
    )
  })

  it('keeps what the site shows', () => {
    for (const table of ['pages', 'sermons', 'speakers', 'series', 'sermon_audio', 'media']) {
      expect(kept).toContain(table)
    }
    for (const table of [
      'bulletins',
      'hymns',
      'home_page',
      'site_settings',
      'payload_migrations',
    ]) {
      expect(kept).toContain(table)
    }
  })

  it('does it all in one transaction, stopping at the first error', () => {
    expect(sql).toMatch(/^\\set ON_ERROR_STOP on\nbegin;\n/m)
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
  })
})

/**
 * The script on a sample of accounts, made and used through Payload: on PostgreSQL (the Tests on
 * PostgreSQL check, TEST_DATABASE_URL), all of it; on SQLite, which can't run it, the statements
 * that change accounts, as the script runs them: emptying the tables it empties, then the update of
 * users.
 */
describe('scripts/staging-sanitize.sql on a sample of accounts', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const onPostgres = Boolean(process.env.TEST_DATABASE_URL)
  const password = 'sanitize-test-password'
  type Account = { name: string; email: string; roles: string[] }
  let before: Account[]

  /** Raw rows, on either database: through node-postgres's pool, or the SQLite (libSQL) client */
  async function query(text: string): Promise<Record<string, unknown>[]> {
    if (onPostgres) return (await payload.db.pool.query(text)).rows
    const sqlite = payload.db.client as unknown as {
      execute: (text: string) => Promise<{ rows: Record<string, unknown>[] }>
    }
    return (await sqlite.execute(text)).rows
  }

  async function sanitize() {
    if (onPostgres) {
      // As psql runs it; its one psql command only says to stop at the first error, as a query does
      await payload.db.pool.query(sql.replace(/^\\set ON_ERROR_STOP on$/m, ''))
      return
    }
    const tables = new Set(
      (await query("select name from sqlite_master where type = 'table'")).map(({ name }) => name),
    )
    for (const table of list('emptied').filter((table) => tables.has(table))) {
      await query(`delete from "${table}"`)
    }
    await query(accountUpdateSQL())
  }

  const accounts = async (): Promise<Account[]> =>
    (
      await payload.find({ collection: 'users', sort: 'email', depth: 0, overrideAccess: true })
    ).docs.map(({ name, email, roles }) => ({ name, email, roles: roles ?? [] }))

  const signIn = (email: string, withPassword = password) =>
    payload.login({ collection: 'users', data: { email, password: withPassword } })

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('staging-sanitize'))
    // The first account is an admin, the others have the roles given
    for (const [email, name, roles] of [
      ['ada@example.test', 'Ada Admin', []],
      ['ed@example.test', 'Ed Editor', ['pages', 'sermons']],
      ['lou@example.test', 'Lou Locked', ['office']],
    ] as const) {
      await payload.create({
        collection: 'users',
        data: { email, name, password, ...(roles.length ? { roles: [...roles] } : {}) },
      })
    }
    // Ada is signed in, Ed has asked for a password reset, and Lou is locked out by wrong passwords
    await signIn('ada@example.test')
    expect(
      await payload.forgotPassword({ collection: 'users', data: { email: 'ed@example.test' } }),
    ).toEqual(expect.any(String))
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(signIn('lou@example.test', 'a-wrong-password')).rejects.toThrow()
    }
    await expect(signIn('lou@example.test')).rejects.toThrow(/locked/i)
    before = await accounts()
    expect((await query('select * from users_sessions')).length).toBe(1)

    await sanitize()
  })

  afterAll(async () => {
    await stop?.()
  })

  it('keeps every account’s name, email and roles', async () => {
    expect(before).toEqual([
      { name: 'Ada Admin', email: 'ada@example.test', roles: ['admin'] },
      { name: 'Ed Editor', email: 'ed@example.test', roles: ['pages', 'sermons'] },
      { name: 'Lou Locked', email: 'lou@example.test', roles: ['office'] },
    ])
    expect(await accounts()).toEqual(before)
  })

  it('leaves no password, session, reset link, failed sign-in or lock', async () => {
    const rows = await query(
      'select hash, salt, reset_password_token, reset_password_expiration, ' +
        'reset_password_requested_at, login_attempts, lock_until from users order by email',
    )
    expect(rows.map((row) => ({ ...row, login_attempts: Number(row.login_attempts) }))).toEqual(
      Array.from({ length: 3 }, () => ({
        hash: 'staging: no password',
        salt: 'staging: no password',
        reset_password_token: null,
        reset_password_expiration: null,
        reset_password_requested_at: null,
        login_attempts: 0,
        lock_until: null,
      })),
    )
    expect(await query('select * from users_sessions')).toEqual([])
  })

  it('lets nobody sign in with any password, but tells them only that it’s wrong', async () => {
    for (const email of ['ada@example.test', 'ed@example.test', 'lou@example.test']) {
      await expect(signIn(email)).rejects.toThrow(/email or password provided is incorrect/)
    }
    await expect(signIn('ed@example.test', 'staging: no password')).rejects.toThrow(
      /email or password provided is incorrect/,
    )
  })

  it('lets each person in once they’ve asked for a password reset', async () => {
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email: 'lou@example.test' },
    })
    await payload.resetPassword({
      collection: 'users',
      data: { token: token as string, password: 'chosen-on-staging-1' },
      overrideAccess: true,
    })
    const { user } = await signIn('lou@example.test', 'chosen-on-staging-1')
    expect(user?.roles).toEqual(['office'])
  })
})
