/**
 * Seeds a throwaway site for tests/int/copyMongoToPostgres.int.spec.ts, which runs it as
 *
 *   DATABASE_URL=mongodb://localhost:27017/<new database> SEED_OUTPUT=<file> \
 *     pnpm payload run tests/fixtures/mongo-copy/seed.ts
 *
 * and writes what the test needs to know about it to SEED_OUTPUT. In a process of its own, as
 * Payload's config picks its database once, as it loads.
 */
import configPromise from '@payload-config'
import { writeFileSync } from 'fs'
import { getPayload } from 'payload'

import { seedForCopy } from '../../helpers/copySeed'

// Only ever a database on this computer: the seed writes made-up documents
const url = process.env.DATABASE_URL ?? ''
if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url) && !url.startsWith('file:')) {
  console.error('DATABASE_URL must be a MongoDB on this computer')
  process.exit(2)
}
if (!process.env.SEED_OUTPUT) {
  console.error('Set SEED_OUTPUT to the file to write the seeded facts to')
  process.exit(2)
}

// No startup tasks: the seed writes everything itself
const payload = await getPayload({ config: configPromise, disableOnInit: true })
try {
  writeFileSync(process.env.SEED_OUTPUT, JSON.stringify(await seedForCopy(payload)))
} catch (err) {
  console.error(err)
  process.exit(1)
}
await payload.destroy()
process.exit(0)
