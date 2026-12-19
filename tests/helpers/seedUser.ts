import { randomUUID } from 'crypto'
import { getPayload, type Payload } from 'payload'

import { isLocalDatabase } from '../../src/utilities/localDatabase.js'

/**
 * The admin account the e2e tests sign in with. Its password is new on every run, so an account a
 * stopped run leaves behind can't be signed in to.
 */
export const testUser = {
  email: 'e2e-admin@example.test',
  name: 'E2E Tester',
  password: randomUUID(),
}

/**
 * Payload on DATABASE_URL, which must be a database on this computer: the tests make an admin
 * there, and `pnpm test` in a shell where DATABASE_URL names the site's database (as when
 * restoring a dump) mustn't make one on the live site.
 */
async function localPayload(): Promise<Payload> {
  if (!isLocalDatabase(process.env.DATABASE_URL)) {
    throw new Error(
      'The e2e tests make an admin account, so they run only on a database on this computer: ' +
        'set DATABASE_URL to a file: URL or a PostgreSQL server on localhost',
    )
  }
  // Only now, so the config reads the DATABASE_URL just checked
  const { default: config } = await import('../../src/payload.config.js')
  return getPayload({ config })
}

// Deletes straight from the database: the test user may be the only admin, and the site
// refuses to delete its last admin
async function deleteTestUser(payload: Payload): Promise<void> {
  await payload.db.deleteMany({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })
}

/**
 * Seeds a test admin for e2e admin tests, in place of any a stopped run left behind.
 */
export async function seedTestUser(): Promise<void> {
  const payload = await localPayload()
  await deleteTestUser(payload)
  await payload.create({
    collection: 'users',
    data: { ...testUser, roles: ['admin'] },
  })
}

/**
 * Cleans up test user after tests
 */
export async function cleanupTestUser(): Promise<void> {
  await deleteTestUser(await localPayload())
}
