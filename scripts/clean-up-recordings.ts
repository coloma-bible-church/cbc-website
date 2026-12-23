/**
 * Makes the cleaned-up copy of every recording that has no up-to-date one, several at once: the
 * recordings uploaded before the site did this by itself, and all of them again after the recipe
 * changes. It does what the site does (src/sermons/sound), on this computer, which needs FFmpeg.
 * Safe to stop (Ctrl+C) and run again: see docs/OPERATIONS.md, "Cleaning up recordings".
 *
 *   pnpm payload run scripts/clean-up-recordings.ts -- [options]
 *
 * Payload loads .env, but variables that are already set win: DATABASE_URL picks the database, and
 * AZURE_AUDIO_CONNECTION_STRING and AZURE_AUDIO_ACCOUNT_BASEURL the recordings' storage, which must
 * be the same site's. Without them, a local database and public/sermon-audio.
 *
 *   --dry-run        Listen to each and say what it would do, writing nothing.
 *   --limit N        Only the first N that need it, newest first.
 *   --recording ID   Just this one, by the number in its address in the admin, even if it's done.
 *   --jobs N         How many at once (default: two fewer than the computer's threads, at most 8).
 */
import configPromise from '@payload-config'
import os from 'os'
import { getPayload } from 'payload'
import { parseArgs } from 'util'

import { type BatchOutcome, cleanUpBatch, siteMismatch, siteNames } from '@/sermons/sound/batch'
import { runFfmpeg } from '@/sermons/sound/ffmpeg'
import { doneLine, loudnessLine } from '@/sermons/sound/status'

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    'dry-run': { type: 'boolean', default: false },
    limit: { type: 'string' },
    recording: { type: 'string' },
    jobs: { type: 'string' },
  },
})

function wholeNumber(name: 'limit' | 'recording' | 'jobs'): number | undefined {
  const value = args[name]
  if (value === undefined) return
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`--${name} takes a whole number above 0`)
  return Number(value)
}

const dryRun = args['dry-run']
const limit = wholeNumber('limit')
const recording = wholeNumber('recording')
const jobs = wholeNumber('jobs') ?? Math.min(Math.max(os.availableParallelism() - 2, 1), 8)

const { DATABASE_URL, AZURE_AUDIO_CONNECTION_STRING } = process.env
const mismatch = siteMismatch(DATABASE_URL, AZURE_AUDIO_CONNECTION_STRING)
if (mismatch) throw new Error(mismatch)
await runFfmpeg(['-version']).catch((cause) => {
  throw new Error('FFmpeg doesn’t run here: install it, or set FFMPEG_PATH to it', { cause })
})

const payload = await getPayload({ config: await configPromise })
// The lines below say what happens; the site's own notes on each step would bury them
payload.logger.level = 'warn'

const stop = new AbortController()
process.once('SIGINT', () => {
  console.log('Stopping, and releasing what was being worked on…')
  stop.abort()
})

function line({ recording, ...outcome }: BatchOutcome): string {
  const about = `${recording.filename ?? 'No file'} (${recording.id}):`
  switch (outcome.result) {
    case 'made':
      // The words the recording's page says, then the numbers
      return `${about} ${doneLine(recording.cleaned!)} ${loudnessLine(recording.cleaned!) ?? ''}`
    case 'heard': {
      const { loudness, steps } = outcome.heard
      const noise = steps.reduceNoise ? ' Background noise would be reduced.' : ''
      return `${about} would be cleaned up. It’s ${loudness.toFixed(1)} LUFS now.${noise}`
    }
    case 'failed':
      return `${about} failed. ${outcome.error}`
    case 'busy':
      return `${about} left alone: it’s being worked on already.`
    case 'changed':
      return `${about} left alone: it was changed or deleted meanwhile.`
    case 'gone':
      return `${about} left alone: it has no file, or was deleted.`
  }
}

try {
  const { database, storage } = siteNames(DATABASE_URL, AZURE_AUDIO_CONNECTION_STRING)
  console.log(`Database: ${database ?? 'on this computer'}`)
  console.log(`Recordings: ${storage ?? 'a folder on this computer'}`)
  if (dryRun) console.log('Dry run: nothing is written.')
  console.log('Looking for recordings to clean up…')

  const outcomes = await cleanUpBatch(payload, {
    dryRun,
    limit,
    recording,
    jobs,
    signal: stop.signal,
    onStart: (count) =>
      console.log(
        count
          ? `${count} to clean up, up to ${jobs} at a time`
          : 'Nothing to clean up: every recording has an up-to-date copy.',
      ),
    onOutcome: (outcome) => console.log(`  ${line(outcome)}`),
  })

  const count = (result: BatchOutcome['result']) =>
    outcomes.filter((outcome) => outcome.result === result).length
  const failed = count('failed')
  console.log(
    `${dryRun ? `Would clean up ${count('heard')}` : `Cleaned up ${count('made')}`}. ` +
      `Failed: ${failed}. Left alone: ${count('busy') + count('changed') + count('gone')}.`,
  )
  if (stop.signal.aborted) console.log('Stopped: run it again for the rest.')
  else if (failed && !dryRun) console.log('Run it again to retry the ones that failed.')
  if (count('made')) {
    console.log('Pages show the new copies within an hour, or at once after a deploy.')
  }
} finally {
  await payload.destroy()
}
