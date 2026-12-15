// @vitest-environment node
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const sql = readFileSync(path.join(root, 'scripts/staging-sanitize.sql'), 'utf8')

/** The tables the newest migration's snapshot says the database has */
function migrationTables(): string[] {
  const dir = path.join(root, 'src/migrations')
  const newest = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .at(-1)!
  const snapshot = JSON.parse(readFileSync(path.join(dir, newest), 'utf8')) as {
    tables: Record<string, { name: string }>
  }
  return Object.values(snapshot.tables)
    .map((table) => table.name)
    .sort()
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

  it('keeps its lists sorted, so they’re easy to check', () => {
    expect(emptied).toEqual([...emptied].sort())
    expect(kept).toEqual([...kept].sort())
  })

  it('deletes the rows of every table it says it empties', () => {
    const deleted = [...sql.matchAll(/^delete from (\w+);$/gm)].map((match) => match[1])
    expect(deleted.sort()).toEqual([...emptied].sort())
  })

  it('takes out every account, visitors’ submissions, the activity log and voiceprints', () => {
    for (const table of [
      'users',
      'users_sessions',
      'activity',
      'form_submissions',
      'form_submissions_submission_data',
      'voiceprints',
      'groupme_posts',
      'payload_preferences',
    ]) {
      expect(emptied).toContain(table)
    }
    // And no staff address stays among forms' recipients
    expect(sql).toMatch(/update forms_emails\s+set\s+email_to = /)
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
