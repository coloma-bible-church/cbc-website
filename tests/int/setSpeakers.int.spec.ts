// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Sermon } from '@/payload-types'
import { kebab } from '@/sermons/services'
import { parseSpeakerList, setSpeakers, speakerChange } from '@/sermons/setSpeakers'
import { startTestPayload } from '../helpers/testPayload'

describe('the list of speakers', () => {
  it('reads old ids and names, skipping a header, comments and blank lines', () => {
    const list = parseSpeakerList(
      'legacyId\tspeaker\n# from voiceprints\n\n34\tSteve  Donoghue\r\n394\tRobert Pruitt\n34\tSteve Donoghue\n',
    )
    expect([...list]).toEqual([
      [34, 'Steve Donoghue'],
      [394, 'Robert Pruitt'],
    ])
  })

  it('turns away lines it can’t read and ids listed with two names', () => {
    expect(() => parseSpeakerList('34\n')).toThrow(/Line 1/)
    expect(() => parseSpeakerList('34\tA\textra\n')).toThrow(/Line 1/)
    expect(() => parseSpeakerList('34\tA\n-2\tB\n')).toThrow(/Line 2/)
    expect(() => parseSpeakerList('34\tA\n34\tB\n')).toThrow(/both A and B/)
  })
})

describe('what giving a sermon a speaker does', () => {
  const published = { id: 1, speaker: null, _status: 'published' as const }
  const draft = { id: 1, speaker: null, _status: 'draft' as const }

  it('saves a published sermon published, and an unpublished one as a draft', () => {
    expect(speakerChange(published, published, 7)).toEqual({ action: 'set', draft: false })
    expect(speakerChange(draft, draft, 7)).toEqual({ action: 'set', draft: true })
  })

  it('goes by the latest version, which the admin shows', () => {
    expect(speakerChange(draft, { ...draft, speaker: 7 }, 7)).toEqual({ action: 'unchanged' })
    expect(speakerChange({ ...draft, speaker: 7 }, draft, 7)).toEqual({
      action: 'set',
      draft: true,
    })
    expect(speakerChange(published, { ...published, speaker: { id: 7 } as never }, '7')).toEqual({
      action: 'unchanged',
    })
  })

  it('leaves another speaker alone unless told to replace it', () => {
    const other = { ...published, speaker: 8 }
    expect(speakerChange(other, other, 7)).toEqual({ action: 'other-speaker' })
    expect(speakerChange(other, other, 7, { replace: true })).toEqual({
      action: 'set',
      draft: false,
    })
  })

  it('leaves a published sermon with a newer unpublished draft to its editor', () => {
    expect(speakerChange(published, draft, 7)).toEqual({ action: 'editor-draft' })
  })
})

describe('setting speakers', () => {
  let payload: Payload
  let stop: () => Promise<void>
  // Hooks would otherwise ask Next.js to revalidate pages
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('setSpeakers'))
  })

  afterAll(async () => {
    await stop?.()
  })

  const speaker = async (name: string) =>
    (await payload.create({ collection: 'speakers', data: { name, slug: kebab(name) }, context }))
      .id
  const sermon = (legacyId: number, data: Partial<Sermon> = {}, { draft = false } = {}) =>
    payload.create({
      collection: 'sermons',
      data: {
        title: `Sermon ${legacyId}`,
        date: new Date(Date.UTC(2014, 0, legacyId, 15)).toISOString(),
        slug: '',
        legacyId,
        _status: draft ? 'draft' : 'published',
        ...data,
      },
      draft,
      context,
    })
  const latest = async (id: number) =>
    payload.findByID({ collection: 'sermons', id, draft: true, depth: 1 })
  const live = async (id: number) => payload.findByID({ collection: 'sermons', id, depth: 1 })
  const speakerName = (doc: Sermon) =>
    doc.speaker && typeof doc.speaker === 'object' ? doc.speaker.name : null

  it('gives each sermon its speaker, creating new ones, and leaves the rest alone', async () => {
    const pruitt = await speaker('Robert Pruitt')
    const brown = await speaker('William Brown')
    const plain = await sermon(1)
    const other = await sermon(2, { speaker: brown })
    const unpublished = await sermon(3, {}, { draft: true })
    const withDraft = await sermon(4)
    await payload.update({
      collection: 'sermons',
      id: withDraft.id,
      data: { title: 'Being edited' },
      draft: true,
      context,
    })
    const done = await sermon(5, { speaker: pruitt })
    const list = new Map([
      [1, 'Robert Pruitt'],
      [2, 'Robert Pruitt'],
      [3, 'steve donoghue'],
      [4, 'Robert Pruitt'],
      [5, 'robert  pruitt'],
      [6, 'Robert Pruitt'],
    ])

    const dry = await setSpeakers(payload, list, { dryRun: true, delay: 0 })
    expect(dry).toMatchObject({ speakersCreated: ['steve donoghue'], set: [1, 3] })
    expect(speakerName(await live(plain.id))).toBeNull()
    expect((await payload.find({ collection: 'speakers' })).totalDocs).toBe(2)

    const r = await setSpeakers(payload, list, { delay: 0 })
    expect(r).toEqual({
      speakersCreated: ['steve donoghue'],
      set: [1, 3],
      unchanged: [5],
      otherSpeaker: [{ legacyId: 2, has: 'William Brown' }],
      editorDraft: [4],
      missing: [6],
      failed: [],
    })
    // Published, so the site shows it
    expect(speakerName(await live(plain.id))).toBe('Robert Pruitt')
    expect((await live(plain.id))._status).toBe('published')
    // Unpublished: only its draft has it, still unpublished
    expect(speakerName(await latest(unpublished.id))).toBe('steve donoghue')
    expect((await latest(unpublished.id))._status).toBe('draft')
    // Left alone
    expect(speakerName(await live(other.id))).toBe('William Brown')
    expect(speakerName(await latest(withDraft.id))).toBeNull()
    expect((await latest(withDraft.id)).title).toBe('Being edited')
    expect(speakerName(await live(done.id))).toBe('Robert Pruitt')

    // Told to, it replaces another speaker; run again, it has nothing left to do
    const replaced = await setSpeakers(payload, list, { replace: new Set([2]), delay: 0 })
    expect(replaced).toMatchObject({ speakersCreated: [], set: [2], unchanged: [1, 3, 5] })
    expect(speakerName(await live(other.id))).toBe('Robert Pruitt')
  })
})
