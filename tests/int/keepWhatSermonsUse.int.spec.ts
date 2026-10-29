// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Sermon } from '@/payload-types'
import { kebab } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>
// Hooks would otherwise ask Next.js to revalidate pages
const context = { disableRevalidate: true }

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('keepWhatSermonsUse'))
})

afterAll(async () => {
  await stop?.()
})

// Straight into the database, where a browser upload leaves it
const recording = async (filename: string) => {
  const now = new Date().toISOString()
  return (
    await payload.db.create({
      collection: 'sermon-audio',
      data: {
        filename,
        mimeType: 'audio/mpeg',
        filesize: 30_000_000,
        duration: 2700,
        createdAt: now,
        updatedAt: now,
      },
    })
  ).id as number
}
const speaker = async (name: string) =>
  (await payload.create({ collection: 'speakers', data: { name, slug: kebab(name) }, context })).id
const series = async (title: string) =>
  (await payload.create({ collection: 'series', data: { title, slug: kebab(title) }, context })).id
// Published unless told to save a draft
const sermon = (data: Partial<Sermon> & Pick<Sermon, 'date' | 'title'>, { draft = false } = {}) =>
  payload.create({
    collection: 'sermons',
    data: { slug: '', _status: draft ? 'draft' : 'published', ...data },
    draft,
    context,
  })
const edit = (id: number, data: Partial<Sermon>, { draft = false } = {}) =>
  payload.update({ collection: 'sermons', id, data, draft, context })

describe('deleting what sermons use', () => {
  it('is turned away while a sermon has the speaker, series or recording, naming it', async () => {
    const who = await speaker('Robert Pruitt')
    const run = await series('Hebrews')
    const audio = await recording('2014-3-2-a-m.mp3')
    await sermon({
      title: 'A Brief Overview of the Book of Hebrews',
      date: '2014-03-02T15:00:00.000Z',
      speaker: who,
      series: run,
      audio,
    })
    for (const [collection, id, what] of [
      ['speakers', who, 'speaker'],
      ['series', run, 'series'],
      ['sermon-audio', audio, 'recording'],
    ] as const) {
      await expect(payload.delete({ collection, id, context })).rejects.toMatchObject({
        status: 409,
        message: expect.stringMatching(
          new RegExp(`^This ${what} is on “A Brief Overview of the Book of Hebrews” \\(.*2014\\)`),
        ),
      })
      // Still there
      expect((await payload.findByID({ collection, id, depth: 0 })).id).toBe(id)
    }
  })

  it('counts an unpublished draft, and lists a few sermons', async () => {
    const who = await speaker('Guest Preacher')
    const first = await sermon({ title: 'First', date: '2014-06-08T15:00:00.000Z' })
    // The sermon as published has no speaker; only its newer draft does
    await edit(first.id, { speaker: who }, { draft: true })
    await expect(payload.delete({ collection: 'speakers', id: who, context })).rejects.toThrow(
      /^This speaker is on “First” .*Take it off that sermon, or give it another speaker/,
    )
    for (const [i, day] of ['06-15', '06-22', '06-29', '07-06'].entries()) {
      await sermon({ title: `Later ${i}`, date: `2014-${day}T15:00:00.000Z`, speaker: who })
    }
    await expect(payload.delete({ collection: 'speakers', id: who, context })).rejects.toThrow(
      /and others\. Take it off those sermons, or give them another speaker/,
    )
  })

  it('goes ahead once no sermon has it, and older versions don’t count', async () => {
    const who = await speaker('Taken Off')
    const audio = await recording('2014-10-26-a-m.mp3')
    const doc = await sermon({
      title: 'The State of Man',
      date: '2014-10-26T15:00:00.000Z',
      speaker: who,
      audio,
    })
    await edit(doc.id, { speaker: null, audio: null })
    await payload.delete({ collection: 'speakers', id: who, context })
    await payload.delete({ collection: 'sermon-audio', id: audio, context })
    const { totalDocs } = await payload.find({
      collection: 'speakers',
      where: { id: { equals: who } },
    })
    expect(totalDocs).toBe(0)
  })

  it('goes by an unpublished sermon’s latest draft, which its own record can be behind', async () => {
    const before = await speaker('R. Pruitt')
    const after = await speaker('Robert Pruitt Jr.')
    const doc = await sermon(
      { title: 'Never Published', date: '2014-11-23T15:00:00.000Z', speaker: before },
      { draft: true },
    )
    // Saving a draft writes only a version, so the sermon's own record keeps the first speaker
    await edit(doc.id, { speaker: after }, { draft: true })
    await payload.delete({ collection: 'speakers', id: before, context })
    await expect(payload.delete({ collection: 'speakers', id: after, context })).rejects.toThrow(
      /^This speaker is on “Never Published”/,
    )
  })

  it('still counts a published sermon whose newer draft dropped it, until that’s published', async () => {
    const who = await speaker('Still Shown')
    const doc = await sermon({ title: 'Shown', date: '2014-11-30T15:00:00.000Z', speaker: who })
    await edit(doc.id, { speaker: null }, { draft: true })
    // The site still shows the speaker
    await expect(payload.delete({ collection: 'speakers', id: who, context })).rejects.toThrow(
      /On a published sermon, publish the change\.$/,
    )
    await edit(doc.id, { speaker: null })
    await payload.delete({ collection: 'speakers', id: who, context })
  })
})
