// What the browser tests see (server.mjs runs this on its scratch database): one sermon with its
// speaker, series and recording, one bulletin, a photo from Media on the home page, and an account for
// the admin. Everything else is the site's built-in words and photos. All made up: the repository is
// public.
import { readdirSync, readFileSync, rmSync } from 'fs'
import path from 'path'
import { getPayload, type File } from 'payload'
import sharp from 'sharp'

import { makeBulletinPreview } from '../../src/bulletins/preview/make.js'
import { samplePdf } from '../../src/bulletins/preview/samplePdf.js'
import config from '../../src/payload.config.js'
import { ADMIN } from './account.js'

// Only server.mjs's scratch database: never one with real content
const database = process.env.DATABASE_URL
if (!database?.startsWith('file:') || !database.includes('cbc-e2e')) {
  throw new Error('The browser tests’ seed runs only on their own scratch database')
}

// An earlier run's uploads, which Payload would otherwise number around
for (const folder of ['public/media', 'public/sermon-audio', 'public/bulletins']) {
  try {
    for (const name of readdirSync(folder)) {
      if (name.startsWith('e2e-') || name.startsWith('2000-01-02-')) {
        rmSync(path.join(folder, name))
      }
    }
  } catch {
    // Not made yet
  }
}

const file = (name: string, mimetype: string, data: Buffer): File => ({
  name,
  mimetype,
  data,
  size: data.length,
})

const payload = await getPayload({ config })
// There's no Next.js here to tell of the changes
const context = { disableRevalidate: true }

const photo = await payload.create({
  collection: 'media',
  data: { alt: 'A plain blue rectangle made for the tests.' },
  file: file(
    'e2e-photo.jpg',
    'image/jpeg',
    await sharp({ create: { width: 2000, height: 1333, channels: 3, background: '#3a5a80' } })
      .jpeg()
      .toBuffer(),
  ),
  context,
})
await payload.updateGlobal({
  slug: 'home-page',
  data: { hero: { photo: photo.id }, _status: 'published' },
  context,
})

const speaker = await payload.create({
  collection: 'speakers',
  data: { name: 'Sam Example', photo: photo.id, slug: '' },
  context,
})
const series = await payload.create({
  collection: 'series',
  data: { title: 'An Example Series', image: photo.id, slug: '' },
  context,
})
const audio = await payload.create({
  collection: 'sermon-audio',
  data: {},
  file: file('e2e-recording.mp3', 'audio/mpeg', readFileSync('tests/fixtures/voice/tone-220.mp3')),
  context,
})
await payload.create({
  collection: 'sermons',
  data: {
    title: 'An Example Sermon About Grace',
    date: '2026-01-04T16:00:00Z',
    speaker: speaker.id,
    series: series.id,
    audio: audio.id,
    passages: [{ book: 'Ps', startChapter: 23 }],
    description: 'A made-up sermon for the browser tests.',
    slug: 'example-sermon',
    generateSlug: false,
    _status: 'published',
  },
  context,
})

// A Sunday no real bulletin has, so the files removed above are only ever the tests' own
const bulletin = await payload.create({
  collection: 'bulletins',
  data: { sunday: '2000-01-02T17:00:00Z', source: 'uploaded' },
  file: file('bulletin.pdf', 'application/pdf', Buffer.from(samplePdf())),
  context,
})
// The site makes it just after a save has answered, which a script has no request for
const preview = await makeBulletinPreview(payload, bulletin.id, { context })
if (preview !== 'made') throw new Error(`The bulletin's preview wasn't made: ${preview}`)

await payload.create({
  collection: 'users',
  data: { ...ADMIN, name: 'An Editor', roles: ['admin'] },
  context,
})

await payload.destroy()
process.exit(0)
