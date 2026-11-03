import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

export const testUser = {
  email: 'dev@payloadcms.com',
  name: 'Dev Tester',
  password: 'test',
}

// Deletes straight from the database: the test user may be the only admin, and the site
// refuses to delete its last admin
async function deleteTestUser(): Promise<void> {
  const payload = await getPayload({ config })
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
 * Seeds a test user for e2e admin tests.
 */
export async function seedTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  // Delete existing test user if any
  await deleteTestUser()

  // Create fresh test user
  await payload.create({
    collection: 'users',
    data: { ...testUser, roles: ['admin'] },
  })
}

/**
 * Cleans up test user after tests
 */
export async function cleanupTestUser(): Promise<void> {
  await deleteTestUser()
}
