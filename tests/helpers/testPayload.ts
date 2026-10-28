import { rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { getPayload, type Payload } from 'payload'

/**
 * Starts Payload on a fresh SQLite database of its own, so a test file sees an empty site.
 * Call from beforeAll; vitest runs each test file in its own process.
 */
export async function startTestPayload(
  name: string,
): Promise<{ payload: Payload; stop: () => Promise<void> }> {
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
