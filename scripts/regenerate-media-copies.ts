/**
 * Gives the photos Media stored before December 2026 their 1200- and 1600-pixel copies, which
 * Payload makes of every photo uploaded since, made the same way, and records them on each item.
 * See src/media/regenerateCopies.ts for how, and what it leaves alone: it only adds files and fills
 * the new copies' columns, never replacing or deleting a file, and keeps each item's updatedAt.
 * Safe to run again: a photo that has its copies is skipped.
 *
 *   pnpm payload run scripts/regenerate-media-copies.ts -- [options]
 *
 * On the site: scripts/run-on-site.sh staging scripts/regenerate-media-copies.ts --dry-run, then
 * without --dry-run, then live. Pages offer the new copies within an hour.
 *
 * Payload loads .env, but variables that are already set win: DATABASE_URL picks the database,
 * and AZURE_STORAGE_CONNECTION_STRING (with AZURE_STORAGE_CONTAINER_NAME if it isn't 'media') the
 * storage, as on the site. Without a connection string, the files are Media's folder, public/media,
 * as on a developer's computer.
 *
 *   --dry-run    Read each photo and make its copies, and say what it would write, writing nothing.
 *   --limit N    Only the first N photos that need copies (by id).
 *   --delay MS   Pause between photos (default 250).
 */
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { parseArgs } from 'util'

import { mediaStore, regenerateCopies } from '@/media/regenerateCopies'

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    'dry-run': { type: 'boolean', default: false },
    limit: { type: 'string' },
    delay: { type: 'string', default: '250' },
  },
})
const dryRun = args['dry-run']
const delay = Number(args.delay)
const limit = args.limit === undefined ? Infinity : Number(args.limit)
if (!(delay >= 0) || !(limit > 0) || (args.limit !== undefined && !Number.isInteger(limit))) {
  throw new Error('--delay takes a number of milliseconds, and --limit a whole number above 0')
}

const payload = await getPayload({ config: await configPromise })
try {
  const store = mediaStore(payload)
  console.log(`${dryRun ? 'Dry run: nothing is written. ' : ''}Media's files: ${store.where}`)
  const r = await regenerateCopies(payload, {
    store,
    dryRun,
    delay,
    limit,
    log: (line) => console.log(`  ${line}`),
  })
  const copies = r.made.flatMap((photo) => photo.copies.filter((copy) => !copy.existing))
  const kb = Math.round(copies.reduce((sum, copy) => sum + copy.filesize, 0) / 1024)
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  console.log(
    `${dryRun ? 'Would give' : 'Gave'} ${count(r.made.length, 'photo its', 'photos their')} ` +
      `copies: ${count(copies.length, 'new file', 'new files')}, ${kb} KB`,
  )
  console.log(`  Had them already: ${r.upToDate}`)
  console.log(`  Narrower than the copies, so Payload makes none: ${r.tooNarrow}`)
  console.log(`  Not pictures (PDFs): ${r.notPictures}`)
  for (const { id, filename, error } of r.failed) {
    console.error(`  ${filename} (item ${id}) failed: ${error}`)
  }
  if (r.stoppedAtLimit) console.log(`Stopped at --limit ${limit}: run it again for the rest.`)
  if (!dryRun && r.made.length) {
    console.log('Pages offer the new copies within an hour, or at once after a redeploy.')
  }
  if (r.failed.length) process.exitCode = 1
} finally {
  await payload.destroy()
}
