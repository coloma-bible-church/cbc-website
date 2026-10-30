/**
 * Gives sermons speakers from a list, e.g. the preachers worked out for sermons the old site left
 * without one. See src/sermons/setSpeakers.ts for what it leaves alone. Safe to run again.
 *
 *   pnpm payload run scripts/set-speakers.ts -- --list <speakers.tsv> [options]
 *
 * The list is tab-separated: a sermon's old id (shown in its sidebar), then the speaker's name.
 * Payload loads .env, but variables that are already set win, so set DATABASE_URL to pick the
 * database.
 *
 *   --dry-run       Say what it would do, creating and changing nothing.
 *   --replace IDS   Old ids (comma-separated) whose speaker may be replaced; others that have a
 *                   speaker already are left alone.
 *   --delay MS      Pause between writes (default 250), for Cosmos DB's 1000 RU/s.
 */
import configPromise from '@payload-config'
import { readFileSync } from 'fs'
import { getPayload } from 'payload'
import { parseArgs } from 'util'

import { idRanges } from '@/sermons/importMapping'
import { parseSpeakerList, setSpeakers } from '@/sermons/setSpeakers'

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    list: { type: 'string' },
    replace: { type: 'string', default: '' },
    'dry-run': { type: 'boolean', default: false },
    delay: { type: 'string', default: '250' },
  },
})
if (!args.list) throw new Error('Pass --list <speakers.tsv> after `--`')
const replace = new Set(args.replace.split(',').filter(Boolean).map(Number))
const delay = Number(args.delay)
if ([...replace].some((id) => !Number.isInteger(id)) || !(delay >= 0)) {
  throw new Error('--replace takes old ids, and --delay a number')
}

const list = parseSpeakerList(readFileSync(args.list, 'utf8'))
const payload = await getPayload({ config: await configPromise })
try {
  const r = await setSpeakers(payload, list, { replace, dryRun: args['dry-run'], delay })
  const ids = (list: number[]) => (list.length ? idRanges(list) : 'none')
  console.log(
    `${args['dry-run'] ? 'Dry run: would give' : 'Gave'} ${r.set.length} sermons their speaker`,
  )
  console.log(
    `  Speakers ${args['dry-run'] ? 'to create' : 'created'}: ${r.speakersCreated.join(', ') || 'none'}`,
  )
  console.log(`  Set: ${ids(r.set)}`)
  console.log(`  Already had that speaker: ${ids(r.unchanged)}`)
  for (const { legacyId, has } of r.otherSpeaker) {
    console.log(`  Left alone, has ${has} (add ${legacyId} to --replace to change it): ${legacyId}`)
  }
  console.log(`  Left alone, an editor's unpublished draft is newer: ${ids(r.editorDraft)}`)
  console.log(`  Not on the site: ${ids(r.missing)}`)
  for (const { legacyId, error } of r.failed) console.error(`  Sermon ${legacyId} failed: ${error}`)
  console.log(
    'Public pages refresh within an hour; redeploy (gh workflow run "Deploy to Azure") to refresh them now.',
  )
  if (r.failed.length) process.exitCode = 1
} finally {
  await payload.destroy()
}
