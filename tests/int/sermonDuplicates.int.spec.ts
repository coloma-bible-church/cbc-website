// @vitest-environment node
import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { createLocalReq, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { SKIP_DUPLICATE_CHECKS } from '@/collections/Sermons/hooks/preventDuplicates'
import type { Sermon, SermonAudio } from '@/payload-types'
import {
  comparableTitle,
  passageMatch,
  passagesOverlap,
  similarTitles,
  type PossibleDuplicate,
} from '@/sermons/duplicates'
import { importContext } from '@/sermons/importMapping'
import { startTestPayload } from '../helpers/testPayload'

// Recordings stored by Payload itself, whatever .env says: the upload test mustn't reach a real
// Azure container. The storage plugins read their settings when the config loads.
vi.hoisted(() => {
  delete process.env.AZURE_AUDIO_CONNECTION_STRING
  delete process.env.AZURE_AUDIO_ACCOUNT_BASEURL
  delete process.env.AZURE_AUDIO_CONTAINER_NAME
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
})

// Saving through the REST API asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('comparing sermons', () => {
  it('compares titles without case, accents, punctuation or “cont.” and “part 2”', () => {
    expect(comparableTitle('The Lord’s Supper (Part 2)')).toBe('the lords supper')
    const same = [
      'The Lord’s Supper',
      "the lord's supper",
      'The Lord’s Supper, cont.',
      'The Lord’s Supper (continued)',
      'The Lord’s Supper – Part II',
      'The Lord’s Supper, pt. 3',
      'THE LORD’S SUPPER cont’d',
      'Thé Lörd’s Süpper!',
    ]
    for (const title of same) expect(similarTitles('The Lord’s Supper', title), title).toBe(true)
    for (const title of ['The Lord’s Table', 'Supper', 'The Lord’s Supper and Baptism']) {
      expect(similarTitles('The Lord’s Supper', title), title).toBe(false)
    }
    // Words that only start like the markers stay
    expect(comparableTitle('Contentment, Part of Godliness')).toBe('contentment part of godliness')
    // A title of nothing but markers matches nothing
    expect(similarTitles('Continued', 'Part 2')).toBe(false)
  })

  it('finds shared verses, counting a whole chapter or book as all of its verses, and tells the same verses from some in common', () => {
    const john = (startChapter?: number, startVerse?: number, endVerse?: number) => ({
      book: 'John',
      startChapter,
      startVerse,
      endVerse,
    })
    // One week's passage, then the next week's
    expect(passagesOverlap([john(10, 1, 10)], [john(10, 11, 18)])).toBe(false)
    expect(passagesOverlap([john(10, 1, 10)], [john(10, 10, 18)])).toBe(true)
    expect(passagesOverlap([john(10)], [john(10, 11, 18)])).toBe(true)
    expect(passagesOverlap([john()], [john(21, 25)])).toBe(true)
    expect(
      passagesOverlap([john(3, 16)], [{ book: '1John', startChapter: 3, startVerse: 16 }]),
    ).toBe(false)
    expect(passagesOverlap([{ book: 'Ps', startChapter: 23 }, john(3)], [john(3, 1, 8)])).toBe(true)
    expect(passagesOverlap([], [john(3)])).toBe(false)
    expect(passagesOverlap(undefined, null)).toBe(false)

    // The same verses, or only some in common
    expect(passageMatch([john(3)], [john(3)])).toBe('same')
    // Ranges that meet cover the same verses as one range
    expect(passageMatch([john(3, 1, 8), john(3, 9, 21)], [john(3, 1, 21)])).toBe('same')
    expect(passageMatch([john(3, 14, 24)], [john(3, 20, 26)])).toBe('overlap')
    expect(passageMatch([john(3)], [john(3, 16)])).toBe('overlap')
    expect(passageMatch([john(3, 1, 8)], [john(3, 9, 21)])).toBeUndefined()
  })
})

describe('with Payload', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let token: string
  // Hooks would otherwise ask Next.js to revalidate pages
  const context = { disableRevalidate: true }
  const DAY = 24 * 60 * 60 * 1000

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermonDuplicates'))
    const credentials = { email: 'editor@example.test', password: 'duplicate-test-password' }
    await payload.create({
      collection: 'users',
      data: { ...credentials, name: 'Ed Editor', roles: ['sermons'] },
    })
    token = (await payload.login({ collection: 'users', data: credentials })).token!
  })

  afterAll(async () => {
    await stop?.()
  })

  // Straight into the database, where a browser upload leaves it
  const recording = async (filename: string, data: Partial<SermonAudio> = {}) => {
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
          ...data,
        },
      })
    ).id as number
  }
  // Published unless told otherwise, as an editor saves it in the admin
  const sermon = (
    data: Partial<Sermon> & Pick<Sermon, 'date'>,
    { draft = false, as = context as Record<string, unknown> } = {},
  ) =>
    payload.create({
      collection: 'sermons',
      // The slug is made from the date and title
      data: { title: 'A Sermon', slug: '', _status: draft ? 'draft' : 'published', ...data },
      draft,
      context: as,
    })
  // Publishes unless told to save a draft
  const edit = (id: number, data: Partial<Sermon>, { draft = false } = {}) =>
    payload.update({ collection: 'sermons', id, data, draft, context })
  // The error an editor sees under the field, with these parts of its message in order
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const turnedAway = (path: string, ...parts: string[]) => ({
    data: {
      errors: [{ path, message: expect.stringMatching(new RegExp(parts.map(escape).join('.*'))) }],
    },
  })
  // Payload's REST API, as the admin calls it
  const api = (path: string, init: RequestInit = {}, as: string | undefined = token) =>
    handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(as ? { Authorization: `JWT ${as}` } : {}),
        },
      }),
    })
  // The sermon editor's possible-duplicates note, for what's entered
  const lookup = (body: object, as?: string) =>
    api('/sermons/possible-duplicates', { method: 'POST', body: JSON.stringify(body) }, as)
  const found = async (body: object) => {
    const res = await lookup(body)
    expect(res.status).toBe(200)
    return ((await res.json()) as { duplicates: PossibleDuplicate[] }).duplicates
  }

  describe('a recording belongs to one sermon', () => {
    it('so another sermon can’t be saved or published with it, and the error names its sermon', async () => {
      const audio = await recording('2025-01-05-a-m.mp3')
      const owner = await sermon({
        title: 'The Good Shepherd',
        date: '2025-01-05T16:00:00Z',
        audio,
      })
      const named = ['This recording is already on “The Good Shepherd” (Sunday, January 5, 2025)']
      const rule = 'A recording belongs to one sermon'

      await expect(sermon({ date: '2025-01-12T16:00:00Z', audio })).rejects.toMatchObject(
        turnedAway('audio', ...named, rule),
      )
      await expect(
        sermon({ date: '2025-01-12T16:00:00Z', audio }, { draft: true }),
      ).rejects.toMatchObject(turnedAway('audio', ...named, rule))
      const other = await sermon({ date: '2025-01-12T16:00:00Z' })
      await expect(edit(other.id, { audio })).rejects.toMatchObject(turnedAway('audio', rule))
      await expect(edit(other.id, { audio }, { draft: true })).rejects.toMatchObject(
        turnedAway('audio', rule),
      )

      // Its own recording is fine, and so is this one once it's off the first sermon
      await edit(other.id, { audio: await recording('2025-01-12-a-m.mp3') })
      await edit(owner.id, { audio: null })
      await sermon({ date: '2025-01-19T16:00:00Z', audio })
    })

    it('shows the editor the message under the Audio field', async () => {
      const audio = await recording('2025-01-26-a-m.mp3')
      await sermon({ title: 'Faith', date: '2025-01-26T16:00:00Z', audio })
      const other = await sermon({ date: '2025-02-02T16:00:00Z' })

      const res = await api(`/sermons/${other.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ audio, _status: 'published' }),
      })
      expect(res.status).toBe(400)
      // The admin puts the message under the field it names, and the field in a toast
      expect(await res.json()).toMatchObject({
        errors: [
          {
            message: 'The following field is invalid: Audio',
            data: { errors: [{ path: 'audio', message: expect.stringContaining('“Faith”') }] },
          },
        ],
      })
    })

    it('counts only published sermons, so a draft’s recording is turned away when it’s published', async () => {
      const audio = await recording('2025-02-09-a-m.mp3')
      const draft = await sermon({ date: '2025-02-09T16:00:00Z', audio }, { draft: true })
      const published = await sermon({ title: 'Hope', date: '2025-02-16T16:00:00Z', audio })

      await expect(edit(draft.id, { _status: 'published' })).rejects.toMatchObject(
        turnedAway('audio', '“Hope” (Sunday, February 16, 2025)'),
      )
      // Nor does an unpublished one count
      await edit(published.id, { _status: 'draft' })
      await edit(draft.id, { _status: 'published' })
    })

    it('leaves a copy of a sermon without its recording', async () => {
      const audio = await recording('2025-02-23-a-m.mp3')
      const original = await sermon({ title: 'Love', date: '2025-02-23T16:00:00Z', audio })
      // As the admin's Duplicate does
      const copy = await payload.duplicate({
        collection: 'sermons',
        id: original.id,
        data: { _status: 'draft' },
        context,
      })
      expect(copy).toMatchObject({ title: 'Love', audio: null, _status: 'draft' })
      expect((await payload.findByID({ collection: 'sermons', id: original.id })).audio).toEqual(
        expect.objectContaining({ id: audio }),
      )
    })
  })

  describe('one sermon per morning or evening service a day', () => {
    it('so a second can’t be published for the same service, and the error names the first', async () => {
      // Sunday, March 2, 2025, 11:00 in Coloma
      await sermon({ title: 'Morning', date: '2025-03-02T16:00:00Z', service: 'morning' })
      const first = [
        '“Morning” (Sunday, March 2, 2025) is already published for the morning service',
      ]

      // Even at another time that day
      await expect(
        sermon({ date: '2025-03-02T14:00:00Z', service: 'morning' }),
      ).rejects.toMatchObject(turnedAway('date', ...first, 'Each morning and evening service'))
      // A draft is fine until it's published
      const draft = await sermon(
        { date: '2025-03-02T16:30:00Z', service: 'morning' },
        { draft: true },
      )
      await expect(edit(draft.id, { _status: 'published' })).rejects.toMatchObject(
        turnedAway('date', ...first),
      )

      // One in the evening, and one the next morning
      await sermon({ title: 'Evening', date: '2025-03-02T23:00:00Z', service: 'evening' })
      await expect(
        sermon({ date: '2025-03-02T23:30:00Z', service: 'evening' }),
      ).rejects.toMatchObject(turnedAway('date', '“Evening” (Sunday, March 2, 2025)'))
      await sermon({ date: '2025-03-03T16:00:00Z', service: 'morning' })

      // Sunday School and Other may have several
      const several = ['sunday-school', 'sunday-school', 'other', 'other'] as const
      for (const [i, service] of several.entries()) {
        await sermon({ title: `Class ${i}`, date: '2025-03-02T15:00:00Z', service })
      }
    })

    it('goes by the day in Coloma, not in UTC', async () => {
      // Sunday, March 9, 2025, 11:00 in Coloma, on daylight saving time from that morning
      await sermon({ title: 'Grace', date: '2025-03-09T15:00:00Z', service: 'morning' })
      // 23:30 that Sunday in Coloma is Monday in UTC
      await expect(
        sermon({ date: '2025-03-10T03:30:00Z', service: 'morning' }),
      ).rejects.toMatchObject(turnedAway('date', '“Grace” (Sunday, March 9, 2025)'))
      // 23:30 on the Saturday before is Sunday in UTC
      await sermon({ date: '2025-03-09T04:30:00Z', service: 'morning' })
    })

    it('checks a published sermon moved onto a day or service that has one', async () => {
      await sermon({ title: 'Peace', date: '2025-03-16T15:00:00Z', service: 'morning' })
      const moved = await sermon({ date: '2025-03-23T15:00:00Z', service: 'morning' })
      const evening = await sermon({ date: '2025-03-16T22:00:00Z', service: 'evening' })
      const peace = '“Peace” (Sunday, March 16, 2025)'

      await expect(edit(moved.id, { date: '2025-03-16T15:30:00Z' })).rejects.toMatchObject(
        turnedAway('date', peace),
      )
      // Another service the same day points at the service
      await expect(edit(evening.id, { service: 'morning' })).rejects.toMatchObject(
        turnedAway('service', peace),
      )
      // A draft with the new date saves, and is turned away when it's published
      await edit(moved.id, { date: '2025-03-16T15:30:00Z' }, { draft: true })
      await expect(edit(moved.id, { _status: 'published' })).rejects.toMatchObject(
        turnedAway('date', peace),
      )
      // Still published as it was
      expect(await payload.findByID({ collection: 'sermons', id: moved.id })).toMatchObject({
        date: '2025-03-23T15:00:00.000Z',
        _status: 'published',
      })
    })
  })

  describe('restoring an old version', () => {
    // Sermon X is published one Sunday morning with its recording, then moved to the next Sunday
    // with another. Y then takes that first morning and that recording.
    const setUp = async (sunday: string, next: string) => {
      const first = await recording(`${sunday}-a-m.mp3`)
      const date = `${sunday}T15:00:00.000Z`
      const x = await sermon({ title: `Moved ${sunday}`, date, audio: first })
      await edit(x.id, { date: `${next}T15:00:00Z`, audio: await recording(`${next}-a-m.mp3`) })
      await sermon({ title: 'Taken', date: `${sunday}T15:30:00Z`, audio: first })
      const { docs } = await payload.findVersions({
        collection: 'sermons',
        where: { parent: { equals: x.id } },
        pagination: false,
      })
      const version = docs.find((v) => v.version.date === date)!.id
      return { x, version }
    }
    // As the admin's Restore button asks
    const restore = (version: number | string, draft: boolean) =>
      api(`/sermons/versions/${version}?draft=${draft}`, { method: 'POST' })

    it('as a draft publishes nothing, so isn’t turned away until it’s published', async () => {
      const { x, version } = await setUp('2025-06-01', '2025-06-08')
      const taken = '“Taken” (Sunday, June 1, 2025)'

      const res = await restore(version, true)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ date: '2025-06-01T15:00:00.000Z', _status: 'draft' })
      // The site still shows it as it was
      expect(await payload.findByID({ collection: 'sermons', id: x.id })).toMatchObject({
        date: '2025-06-08T15:00:00.000Z',
        _status: 'published',
      })
      // Publishing it from the editor says what's in the way, under the field
      await expect(edit(x.id, { _status: 'published' })).rejects.toMatchObject(
        turnedAway('audio', taken),
      )
      await expect(edit(x.id, { audio: null, _status: 'published' })).rejects.toMatchObject(
        turnedAway('date', `${taken} is already published`),
      )
    })

    it('that publishes it is turned away, and the admin’s message says to restore it as a draft', async () => {
      const { x, version } = await setUp('2025-06-15', '2025-06-22')

      const res = await restore(version, false)
      expect(res.status).toBe(400)
      expect(JSON.stringify(await res.json())).toContain('“Taken” (Sunday, June 15, 2025)')
      expect(await payload.findByID({ collection: 'sermons', id: x.id })).toMatchObject({
        date: '2025-06-22T15:00:00.000Z',
        _status: 'published',
      })
      // The Restore button shows only this, whatever the response says
      const { t } = await createLocalReq({}, payload)
      expect(t('version:problemRestoringVersion')).toMatch(
        /^There was a problem restoring this version\. .*Restore as draft/,
      )
    })
  })

  describe('duplicates the import brought', () => {
    // 537 and 538 on the old site: one morning, one recording, entered twice
    const twice = async (date: string) => {
      const audio = await recording(`${date}-twice.mp3`)
      const entry = { date, service: 'morning', audio } as const
      const first = await sermon({ title: 'Entered Twice', ...entry }, { as: importContext() })
      // The import gives the second the slug of its own that it plans
      const second = await sermon(
        { title: 'Entered Twice', ...entry, slug: `${first.slug}-2`, generateSlug: false },
        { as: importContext() },
      )
      return { audio, first, second }
    }

    it('are saved by the import, whose context skips both checks', async () => {
      expect(importContext()).toMatchObject({
        disableRevalidate: true,
        [SKIP_DUPLICATE_CHECKS]: true,
      })
      const { audio, first, second } = await twice('2025-04-06T15:00:00Z')
      expect([first._status, second._status]).toEqual(['published', 'published'])
      expect([first.audio, second.audio]).toEqual([
        expect.objectContaining({ id: audio }),
        expect.objectContaining({ id: audio }),
      ])
      // Without it, the same sermon is turned away
      await expect(
        sermon({ date: '2025-04-06T15:00:00Z', service: 'evening', audio }),
      ).rejects.toMatchObject(turnedAway('audio', '“Entered Twice”'))
      // And the import can still link a recording to one of them
      await payload.update({
        collection: 'sermons',
        id: second.id,
        data: { audio: await recording('2025-04-06-relinked.mp3') },
        context: importContext(),
      })
      await payload.update({
        collection: 'sermons',
        id: second.id,
        data: { audio },
        context: importContext(),
      })
    })

    it('don’t stop editors changing anything else about them', async () => {
      const { first, second } = await twice('2025-04-13T15:00:00Z')
      for (const doc of [first, second]) {
        await edit(doc.id, { description: 'Edited' })
        // A draft, then publishing it
        await edit(doc.id, { title: 'Retitled' }, { draft: true })
        await edit(doc.id, { _status: 'published' })
        // Another time the same morning
        await edit(doc.id, { date: '2025-04-13T15:15:00Z' })
      }
      // Republishing either after unpublishing it is the moment to settle it
      await edit(second.id, { _status: 'draft' })
      await expect(edit(second.id, { _status: 'published' })).rejects.toMatchObject(
        turnedAway('audio', '“Retitled” (Sunday, April 13, 2025)'),
      )
    })
  })

  describe('the possible-duplicates note', () => {
    let shepherd: Sermon
    const psalm23: Sermon['passages'] = [{ book: 'Ps', startChapter: 23 }]

    beforeAll(async () => {
      // Recordings that may each be another uploaded again
      const uploadedFirst = await recording('2025-08-06-other.mp3')
      const audio = await recording('2025-08-10-a-m.mp3', { possibleDuplicateOf: uploadedFirst })
      const twin = { possibleDuplicateOf: audio }
      const uploadedAgain = await recording('2025-08-20-other.mp3', twin)
      const yearBefore = await recording('2024-08-11-a-m.mp3', twin)
      // An editor found this one is a different sermon
      const different = await recording('2025-08-10-p-m.mp3', { ...twin, notADuplicate: true })

      // Sunday, August 10, 2025
      shepherd = await sermon({
        title: 'The Lord Is My Shepherd',
        date: '2025-08-10T15:00:00Z',
        passages: psalm23,
        audio,
      })
      const others: [string, string, Partial<Sermon>, Record<string, unknown>?][] = [
        // Two weeks before, at the same time
        [
          'Psalm 23',
          '2025-07-27T15:00:00Z',
          { passages: [{ book: 'Ps', startChapter: 23, startVerse: 4 }] },
        ],
        // Re-entered the Wednesday after
        ['The LORD is my shepherd, continued', '2025-08-13T16:00:00Z', { service: 'other' }],
        [
          'Green Pastures',
          '2025-08-17T15:00:00Z',
          { passages: [{ book: 'Ps', startChapter: 23, startVerse: 1, endVerse: 3 }] },
        ],
        [
          'Born Again',
          '2025-08-17T22:00:00Z',
          { service: 'evening', passages: [{ book: 'John', startChapter: 3 }] },
        ],
        // The evening two weeks after; the day after that is too late
        ['The Lord Is My Shepherd', '2025-08-24T22:00:00Z', { service: 'evening' }],
        ['The Lord Is My Shepherd', '2025-08-25T16:00:00Z', { service: 'other' }],
        // The same recording, years apart
        ['Shared Recording', '2023-03-05T16:00:00Z', { audio }, importContext()],
        // Recordings that may be it uploaded again: listed only for sermons near this one, and
        // not once an editor has said they're different
        ['Uploaded First', '2025-08-06T16:00:00Z', { service: 'other', audio: uploadedFirst }],
        ['Uploaded Again', '2025-08-20T16:00:00Z', { service: 'other', audio: uploadedAgain }],
        ['A Year Before', '2024-08-11T15:00:00Z', { audio: yearBefore }],
        ['Different Sermon', '2025-08-10T22:00:00Z', { service: 'evening', audio: different }],
      ]
      for (const [title, date, data, as] of others) {
        await sermon({ title, date, ...data }, { as })
      }
      // An unpublished draft counts too
      await sermon(
        { title: 'Shepherd Psalm', date: '2025-08-03T15:00:00Z', passages: psalm23 },
        { draft: true },
      )
    })

    it('lists other sermons near its date with a similar title or passage, and with its recording or one like it', async () => {
      const { id, title, date, passages, audio } = shepherd
      const duplicates = await found({
        id,
        title,
        date,
        passages,
        audio: (audio as SermonAudio).id,
      })
      expect(duplicates.map((d) => [d.title, d.reasons])).toEqual([
        ['Shared Recording', ['recording']],
        // Psalm 23:4, inside the whole psalm
        ['Psalm 23', ['overlapping-passage']],
        ['Shepherd Psalm', ['same-passage']],
        ['Uploaded First', ['similar-recording']],
        ['The LORD is my shepherd, continued', ['title']],
        ['Green Pastures', ['overlapping-passage']],
        ['Uploaded Again', ['similar-recording']],
        ['The Lord Is My Shepherd', ['title']],
      ])
      expect(duplicates[2]).toMatchObject({ published: false })
      expect(duplicates[4]).toMatchObject({ published: true, date: '2025-08-13T16:00:00.000Z' })
    })

    it('reads each sermon as last saved, drafts too, and says which ones the site shows', async () => {
      const audio = await recording('2025-07-06-a-m.mp3')
      // Never published, so Payload saves the drafts after its first only as versions
      const untitled = await sermon(
        { title: 'Untitled', date: '2025-07-06T15:00:00Z' },
        { draft: true },
      )
      await edit(untitled.id, { title: 'The Good Shepherd', audio }, { draft: true })
      // First saved on the wrong date
      const moved = await sermon(
        { title: 'The Good Shepherd', date: '2025-01-26T22:00:00Z', service: 'evening' },
        { draft: true },
      )
      await edit(moved.id, { date: '2025-07-13T22:00:00Z' }, { draft: true })
      // Published, with a newer draft
      const published = await sermon({
        title: 'The Good Shepherd, Part 2',
        date: '2025-06-29T22:00:00Z',
        service: 'evening',
      })
      await edit(published.id, { description: 'Not finished' }, { draft: true })

      const duplicates = await found({
        title: 'The Good Shepherd',
        date: '2025-07-06T15:00:00Z',
        audio,
      })
      expect(
        duplicates.map(({ id, date, published, reasons }) => [id, date, published, reasons]),
      ).toEqual([
        [published.id, '2025-06-29T22:00:00.000Z', true, ['title']],
        [untitled.id, '2025-07-06T15:00:00.000Z', false, ['title', 'recording']],
        [moved.id, '2025-07-13T22:00:00.000Z', false, ['title']],
      ])
      // Not where it was first saved
      expect(await found({ title: 'The Good Shepherd', date: '2025-01-26T22:00:00Z' })).toEqual([])
    })

    it('includes the sermon itself while it’s unsaved, and nothing when there’s nothing', async () => {
      const { title, date, passages } = shepherd
      const duplicates = await found({ title, date, passages })
      // Itself, and the one two weeks later
      expect(duplicates.filter((d) => d.title === title).map((d) => d.reasons)).toEqual([
        ['title', 'same-passage'],
        ['title'],
      ])

      expect(await found({ title: 'Nothing Like It', date: '2019-06-02T15:00:00Z' })).toEqual([])
      expect(await found({})).toEqual([])
      // What isn't a title, date, passage or id is left out
      expect(
        await found({ title: 7, date: 'soon', passages: 'Ps 23', audio: 'x; drop', id: {} }),
      ).toEqual([])
    })

    it('is only for people signed in', async () => {
      expect((await lookup({ date: shepherd.date }, '')).status).toBe(403)
    })
  })

  describe('a recording uploaded twice', () => {
    // Seconds of silent MP3: 1152-sample frames at 44.1 kHz (128 kbit/s, 417 bytes each)
    const silence = (seconds: number) => {
      const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc4]), Buffer.alloc(413)])
      return Buffer.concat(Array<Buffer>(Math.round((seconds * 44_100) / 1152)).fill(frame))
    }
    const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString()

    it('is noted on the new recording when it reads the length, and in the sermon note', async () => {
      const mp3 = silence(10)
      const size = mp3.length
      // Already in storage: the closest in length, and others too far off in some way
      const closest = await recording('closest.mp3', {
        duration: 11,
        filesize: size - 700,
        createdAt: daysAgo(1),
      })
      for (const [filename, data] of [
        ['close.mp3', { duration: 13, filesize: size + 300, createdAt: daysAgo(2) }],
        ['longer.mp3', { duration: 26, filesize: size }],
        ['bigger.mp3', { duration: 10, filesize: Math.ceil(size / 0.97) + 100 }],
        ['smaller.mp3', { duration: 10, filesize: Math.floor(size * 0.97) - 100 }],
        ['last-week.mp3', { duration: 10, filesize: size, createdAt: daysAgo(8) }],
      ] as const) {
        await recording(filename, data)
      }

      // The length check fetches the file from the site, which isn't running here
      const siteFetch = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (input, init) =>
          handleEndpoints({ config: payload.config, request: new Request(input, init) }),
        )
      // Files go to a folder of the test's own, not public/sermon-audio
      const upload = payload.collections['sermon-audio'].config.upload
      const staticDir = upload.staticDir
      upload.staticDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-sermon-duplicates-'))
      const uploadFile = (name: string, data: Buffer) =>
        payload.create({
          collection: 'sermon-audio',
          data: {},
          file: { data, mimetype: 'audio/mpeg', name, size: data.length },
          context,
        })

      try {
        const again = await uploadFile('uploaded-again.mp3', mp3)
        expect(again).toMatchObject({ duration: 10, possibleDuplicateOf: closest })
        expect(
          await payload.findByID({ collection: 'sermon-audio', id: again.id, depth: 2 }),
        ).toMatchObject({ duration: 10, possibleDuplicateOf: closest })

        // Nothing else is five seconds long and that size
        const other = await uploadFile('another.mp3', silence(5))
        expect(other).toMatchObject({ duration: 5, possibleDuplicateOf: null })

        // Each sermon's note points at the other
        const first = await sermon({ title: 'Joy', date: '2024-11-03T15:00:00Z', audio: closest })
        const second = await sermon({
          title: 'Peace',
          date: '2024-11-03T22:00:00Z',
          service: 'evening',
          audio: again.id,
        })
        const note = ({ id, title, date }: Sermon, audio: number) =>
          found({ id, title, date, audio })
        expect(await note(first, closest)).toEqual([
          expect.objectContaining({ title: 'Peace', reasons: ['similar-recording'] }),
        ])
        expect(await note(second, again.id)).toEqual([
          expect.objectContaining({ title: 'Joy', reasons: ['similar-recording'] }),
        ])

        // An editor who finds they're different sermons says so on the recording
        const res = await api(`/sermon-audio/${again.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ notADuplicate: true }),
        })
        expect(res.status).toBe(200)
        expect(await note(first, closest)).toEqual([])
        expect(await note(second, again.id)).toEqual([])
        // Still noted, and still the same length
        expect(await payload.findByID({ collection: 'sermon-audio', id: again.id })).toMatchObject({
          duration: 10,
          possibleDuplicateOf: closest,
          notADuplicate: true,
        })

        // Deleting the other recording, as for a real duplicate, clears the note on this one. A
        // recording a sermon still has can't be deleted, so it comes off its sermon first.
        await expect(
          payload.delete({ collection: 'sermon-audio', id: closest, context }),
        ).rejects.toThrow(/^This recording is on “Joy”/)
        await payload.update({
          collection: 'sermons',
          id: first.id,
          data: { audio: null },
          context,
        })
        await payload.delete({ collection: 'sermon-audio', id: closest, context })
        expect(await payload.findByID({ collection: 'sermon-audio', id: again.id })).toMatchObject({
          possibleDuplicateOf: null,
          notADuplicate: false,
        })
      } finally {
        siteFetch.mockRestore()
        rmSync(upload.staticDir!, { recursive: true, force: true })
        upload.staticDir = staticDir
      }
    })
  })
})
