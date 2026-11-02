// @vitest-environment node
import { spawn } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { MongoClient } from 'mongodb'
import os from 'os'
import path from 'path'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { checksOfCopiedSite } from '../helpers/copyChecks'
import type { CopyFacts } from '../helpers/copySeed'

// Nothing here runs inside Next.js, so revalidating pages does nothing
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/**
 * The move from MongoDB to PostgreSQL, end to end, as the "Move database" workflow runs it: a site
 * seeded through Payload on MongoDB (tests/helpers/copySeed.ts), copied by
 * scripts/copy-mongo-to-postgres.ts, then checked through Payload on the copy. Needs both servers
 * on this computer: MONGO_URL (mongodb://localhost:27017) and a PostgreSQL server in
 * TEST_DATABASE_URL or DATABASE_URL; CI's "Tests on PostgreSQL" job has them. Skipped otherwise.
 * It makes a database of its own on each, and drops both after.
 */
const onThisComputer = (url: string | undefined, scheme: RegExp) => {
  try {
    const { protocol, hostname } = new URL(url ?? '')
    return scheme.test(protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  } catch {
    return false
  }
}
const MONGO = process.env.MONGO_URL
const SERVER = [process.env.TEST_DATABASE_URL, process.env.DATABASE_URL].find((url) =>
  onThisComputer(url, /^postgres(ql)?:$/),
)
const enabled = onThisComputer(MONGO, /^mongodb:$/) && Boolean(SERVER)

const name = `cbc_copy_${process.pid}_${Date.now().toString(36)}`
const at = (server: string) => {
  const url = new URL(server)
  url.pathname = `/${name}`
  return url.href
}

/** Runs a script as `pnpm payload run` does, with these settings */
function run(script: string, args: string[], env: Record<string, string>) {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      [path.resolve('node_modules/payload/bin.js'), 'run', script, '--', ...args],
      {
        env: {
          ...process.env,
          NODE_OPTIONS: '--no-deprecation',
          PAYLOAD_SECRET: 'test-only',
          ...env,
        },
      },
    )
    let output = ''
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('close', (code) => resolve({ code, output }))
  })
}

describe.skipIf(!enabled)('copying the site from MongoDB to PostgreSQL', () => {
  const mongoURL = enabled ? at(MONGO!) : ''
  const postgresURL = enabled ? at(SERVER!) : ''
  // As scripts/move-database.sh runs it
  const copy = (...args: string[]) =>
    run('scripts/copy-mongo-to-postgres.ts', args, {
      MONGO_URL: mongoURL,
      DATABASE_URL: postgresURL,
      NODE_ENV: 'production',
    })
  let temp = ''
  let facts: CopyFacts
  let first: { code: number | null; output: string }
  let again: { code: number | null; output: string }
  let replaced: { code: number | null; output: string }
  let payload: Payload | undefined

  beforeAll(async () => {
    temp = mkdtempSync(path.join(os.tmpdir(), 'cbc-copy-'))
    const seeded = await run('tests/fixtures/mongo-copy/seed.ts', [], {
      DATABASE_URL: mongoURL,
      SEED_OUTPUT: path.join(temp, 'facts.json'),
    })
    expect(seeded.code, seeded.output).toBe(0)
    facts = JSON.parse(readFileSync(path.join(temp, 'facts.json'), 'utf8'))

    // Naming the database as the workflow does
    first = await copy('--mongo-database', name)
    again = await copy()
    replaced = await copy('--replace')

    process.env.DATABASE_URL = postgresURL
    // The copy made the tables; Payload mustn't change them as a database on this computer
    process.env.PAYLOAD_MIGRATING = 'true'
    const { default: config } = await import('@/payload.config')
    payload = await getPayload({ config: await config, key: 'copied' })
  }, 600_000)

  afterAll(async () => {
    if (payload) {
      const { pg, pool } = payload.db as unknown as PostgresAdapter
      await payload.destroy()
      // As tests/helpers/testPayload.ts: FORCE ends the connection Payload keeps
      pool.on('error', () => {})
      const client = new pg.Client({ connectionString: SERVER })
      await client.connect()
      await client
        .query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
        .finally(() => client.end())
    }
    if (enabled) {
      const mongo = new MongoClient(mongoURL)
      await mongo.connect()
      await mongo.db(name).dropDatabase()
      await mongo.close()
    }
    if (temp) rmSync(temp, { recursive: true, force: true })
  })

  it('copies, prints the counts, and never a password', () => {
    expect(first.code, first.output).toBe(0)
    expect(first.output).toMatch(/sermons\s+3\s+3\b/)
    expect(first.output).toMatch(/sermons \(versions\)\s+5\s+5\b/)
    expect(first.output).toMatch(/voiceprints\s+2\s+1\s+1 left out: its recording was deleted/)
    expect(first.output).toContain('Search results made again')
    for (const url of [mongoURL, postgresURL]) {
      const password = new URL(url).password
      if (password) expect(first.output).not.toContain(decodeURIComponent(password))
    }
    expect(first.output).not.toContain(postgresURL)
  })

  it('leaves a database that has documents alone, unless told to replace them', () => {
    expect(again.code, again.output).toBe(3)
    expect(again.output).toContain('--replace')
    expect(replaced.code, replaced.output).toBe(0)
    expect(replaced.output).toContain('Emptying PostgreSQL first')
  })

  checksOfCopiedSite(() => ({ payload: payload!, facts }))
})
