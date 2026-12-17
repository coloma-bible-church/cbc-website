// @vitest-environment node
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'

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

/** One of the script's lists: `<name> constant text[] := array[ 'a', 'b' ];` */
function list(name: string): string[] {
  const body = new RegExp(`${name} constant text\\[\\] := array\\[([^\\]]*)\\]`).exec(sql)?.[1]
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

  it('stops at a table it doesn’t know before it changes anything', () => {
    const unknown = sql.indexOf("doesn''t know the table(s)")
    expect(unknown).toBeGreaterThan(-1)
    expect(unknown).toBeLessThan(sql.indexOf("execute format('delete from"))
    expect(unknown).toBeLessThan(sql.indexOf('update forms_emails'))
  })

  it('takes out every account, visitors’ submissions, the activity log and voiceprints', () => {
    for (const table of [
      'users',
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
