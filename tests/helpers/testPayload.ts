import { rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { getPayload, type Payload } from 'payload'

import { isLocalDatabase } from '@/utilities/localDatabase'

type TestPayload = { payload: Payload; stop: () => Promise<void> }

/**
 * Starts Payload on a fresh database of its own, so a test file sees an empty site: a SQLite file,
 * or a new database on the PostgreSQL server that TEST_DATABASE_URL names, if it's set. Call from
 * beforeAll; vitest runs each test file in its own process.
 */
export async function startTestPayload(name: string): Promise<TestPayload> {
  const server = process.env.TEST_DATABASE_URL
  if (server) return startOnPostgres(name, server)

  const dbFile = path.join(os.tmpdir(), `cbc-${name}-${process.pid}.db`)
  rmSync(dbFile, { force: true })
  process.env.DATABASE_URL = `file:${dbFile}`
  const { default: config } = await import('@/payload.config')
  const payload = await getPayload({ config: await config })

  return {
    payload,
    stop: async () => {
      await payload.destroy()
      try {
        rmSync(dbFile, { force: true })
      } catch {
        // Windows can keep the file locked a little longer; it's in the temp folder anyway
      }
    },
  }
}

/**
 * On PostgreSQL, each test file gets a database of its own on the server, which Payload creates
 * and fills with the tables as it starts (it does both for a server on this computer), and stop
 * drops. Its name is new each time, so a run that never got to stop can't leave rows behind.
 */
async function startOnPostgres(name: string, server: string): Promise<TestPayload> {
  const url = new URL(server)
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    throw new Error('TEST_DATABASE_URL must be a postgres:// URL')
  }
  // The tests create and drop databases, so only ever on a server on this computer, never the
  // site's own
  if (!isLocalDatabase(server)) {
    throw new Error('TEST_DATABASE_URL must be a PostgreSQL server on this computer (localhost)')
  }
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 30)
  const database = `cbc_test_${slug}_${process.pid}_${Date.now().toString(36)}`
  url.pathname = `/${database}`
  process.env.DATABASE_URL = url.href
  const { default: config } = await import('@/payload.config')
  const payload = await getPayload({ config: await config })

  return {
    payload,
    stop: async () => {
      const { pg, pool } = payload.db
      await payload.destroy()
      if (!pg) return
      // Payload keeps one of its connections checked out for good, so its pool never finishes
      // closing. Dropping the database with FORCE ends them all instead, which the pool would
      // otherwise report as an error.
      pool.on('error', () => {})
      const client = new pg.Client({ connectionString: server })
      await client.connect()
      try {
        await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
      } finally {
        await client.end()
      }
    },
  }
}
