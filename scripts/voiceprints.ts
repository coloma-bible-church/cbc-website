/**
 * Listens to every recording that has no voiceprint from the current model yet, so speaker
 * suggestions and the speaker check know their voices. The site does the same for one recording
 * the first time a sermon editor asks; this does all of them, off the web app's one CPU. Safe to
 * run again: it skips recordings that have one (or a note of why they can't).
 *
 *   pnpm payload run scripts/voiceprints.ts -- [--limit N] [--delay MS]
 *
 * Payload loads .env, but variables that are already set win: set DATABASE_URL, and
 * AZURE_AUDIO_CONNECTION_STRING (it reads the model) and AZURE_AUDIO_ACCOUNT_BASEURL (the
 * recordings' addresses), for the site it should fill.
 */
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { parseArgs } from 'util'

import { isThrottled } from '@/sermons/importMapping'
import { VOICE_MODEL } from '@/sermons/voice/model'
import { voiceOfRecording } from '@/sermons/voice/recordings'
import { SLICING } from '@/sermons/voice/voiceprint'

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    limit: { type: 'string' },
    delay: { type: 'string', default: '250' },
  },
})
const limit = args.limit === undefined ? Infinity : Number(args.limit)
const delay = Number(args.delay)
if (!(limit > 0) || !(delay >= 0)) throw new Error('--limit and --delay take a number')
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const payload = await getPayload({ config: await configPromise })
try {
  const [recordings, done] = [
    await payload.find({
      collection: 'sermon-audio',
      depth: 0,
      pagination: false,
      select: { url: true, filename: true, mimeType: true, filesize: true, duration: true },
      overrideAccess: true,
    }),
    await payload.find({
      collection: 'voiceprints',
      where: {
        and: [{ model: { equals: VOICE_MODEL.sha256 } }, { slicing: { equals: SLICING } }],
      },
      depth: 0,
      pagination: false,
      select: { recording: true },
      overrideAccess: true,
    }),
  ]
  const heard = new Set(done.docs.map((d) => String(d.recording)))
  const todo = recordings.docs.filter((r) => !heard.has(String(r.id))).slice(0, limit)
  console.log(
    `${recordings.docs.length} recordings, ${heard.size} heard before, ${todo.length} to listen to`,
  )
  const failed: string[] = []
  const unheard: string[] = []
  for (const [i, recording] of todo.entries()) {
    for (let attempt = 1; ; attempt++) {
      try {
        const { error } = await voiceOfRecording(payload, recording)
        if (error) unheard.push(`${recording.filename}: ${error}`)
        break
      } catch (err) {
        if (isThrottled(err) && attempt < 8) {
          await sleep(Math.min(30_000, 500 * 2 ** attempt))
          continue
        }
        failed.push(`${recording.filename}: ${err instanceof Error ? err.message : String(err)}`)
        break
      }
    }
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1} of ${todo.length}`)
    await sleep(delay)
  }
  console.log(
    `Listened to ${todo.length - failed.length}; ${unheard.length} without a voice, ${failed.length} failed`,
  )
  for (const line of unheard) console.log(`  no voice: ${line}`)
  for (const line of failed) console.error(`  failed: ${line}`)
  if (failed.length) process.exitCode = 1
} finally {
  await payload.destroy()
}
