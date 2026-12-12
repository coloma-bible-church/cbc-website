// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { Sermon } from '@/payload-types'
import { VERSION_SELECT, versionIsBehind } from '@/sermons/importMapping'
import { kebab, sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

describe('renaming a speaker or series', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const WRITE = { overrideAccess: true, depth: 0, context: { disableRevalidate: true } } as const
  // Ids by name or title; each collection numbers its own on SQLite
  const speakers: Record<string, number> = {}
  const series: Record<string, number> = {}
  const sermons: Record<string, number> = {}

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermonRename'))
    for (const name of ['John Smith', 'Mike Sortwell']) {
      const data = { name, slug: kebab(name) }
      speakers[name] = (await payload.create({ collection: 'speakers', data, ...WRITE })).id
    }
    for (const title of ['The Gospel of God', 'Book of Acts']) {
      const data = { title, slug: kebab(title) }
      series[title] = (await payload.create({ collection: 'series', data, ...WRITE })).id
    }
    const sermon = async (title: string, date: string, data: Partial<Sermon>, draft = false) => {
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          title,
          date,
          slug: sermonSlug(date, title),
          _status: draft ? 'draft' : 'published',
          ...data,
        },
        draft,
        ...WRITE,
      })
      sermons[title] = doc.id
    }
    await sermon('Justified Freely', '2024-03-03T15:00:00.000Z', {
      speaker: speakers['John Smith'],
      series: series['The Gospel of God'],
      passages: [{ book: 'Rom', startChapter: 3, startVerse: 21, endVerse: 26 }],
      description: 'The righteousness of God apart from the law.',
    })
    await sermon('Witnesses', '2024-03-10T15:00:00.000Z', {
      speaker: speakers['John Smith'],
      series: series['Book of Acts'],
    })
    await sermon('No Condemnation', '2024-03-17T15:00:00.000Z', {
      speaker: speakers['Mike Sortwell'],
      series: series['The Gospel of God'],
    })
    const draft = true
    await sermon(
      'Not Yet Preached',
      '2024-03-24T15:00:00.000Z',
      { speaker: speakers['John Smith'] },
      draft,
    )
    // Editors' pending drafts: one moves a sermon away from John Smith, one moves one to him
    for (const [title, speaker] of [
      ['Witnesses', 'Mike Sortwell'],
      ['No Condemnation', 'John Smith'],
    ]) {
      await payload.update({
        collection: 'sermons',
        id: sermons[title],
        data: { speaker: speakers[speaker] },
        draft,
        ...WRITE,
      })
    }
  })

  afterAll(async () => {
    await stop?.()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const titlesOf = (docs: { id: number }[]) =>
    docs.map(({ id }) => Object.keys(sermons).find((title) => sermons[title] === id)).sort()
  // As the admin's list searches: each sermon's latest version, by title or search text
  const adminSearch = async (q: string) =>
    titlesOf(
      (
        await payload.find({
          collection: 'sermons',
          draft: true,
          where: { or: [{ title: { like: q } }, { searchText: { like: q } }] },
          depth: 0,
          pagination: false,
          overrideAccess: true,
        })
      ).docs,
    )
  // As the site searches: the main documents
  const siteSearch = async (q: string) =>
    titlesOf(
      (
        await payload.find({
          collection: 'sermons',
          where: { searchText: { like: q } },
          depth: 0,
          pagination: false,
          overrideAccess: true,
        })
      ).docs,
    )
  const mainDocs = async () =>
    (
      await payload.find({
        collection: 'sermons',
        depth: 0,
        pagination: false,
        sort: 'id',
        overrideAccess: true,
      })
    ).docs
  const allVersions = async () =>
    (
      await payload.findVersions({
        collection: 'sermons',
        depth: 0,
        pagination: false,
        sort: 'id',
        overrideAccess: true,
      })
    ).docs
  const latestOf = async (title: string) =>
    (await allVersions()).find((v) => v.parent === sermons[title] && v.latest)!
  const withoutSearchText = <T extends { searchText?: string | null }>(doc: T) => {
    const { searchText: _, ...rest } = doc
    return rest
  }
  // Calls for sermons, leaving out the update of the speaker or series itself
  const sermonCalls = (spy: { mock: { calls: [{ collection: string }][] } }) =>
    spy.mock.calls.filter(([args]) => args.collection === 'sermons').length

  it('rewrites the text the admin and the site search, in the sermons that name a speaker', async () => {
    const main = await mainDocs()
    const versions = await allVersions()
    expect(await adminSearch('john smith')).toEqual([
      'Justified Freely',
      'No Condemnation',
      'Not Yet Preached',
    ])
    await new Promise((resolve) => setTimeout(resolve, 20))
    const writes = [vi.spyOn(payload.db, 'updateOne'), vi.spyOn(payload.db, 'updateVersion')]

    await payload.update({
      collection: 'speakers',
      id: speakers['John Smith'],
      data: { name: 'Jonathan Smythe' },
      ...WRITE,
    })
    // The admin finds them by the new name, the editor's draft of No Condemnation included, and
    // none by the old one
    expect(await adminSearch('jonathan smythe')).toEqual([
      'Justified Freely',
      'No Condemnation',
      'Not Yet Preached',
    ])
    expect(await adminSearch('john smith')).toEqual([])
    // The site searches the main documents, which have him on Witnesses until its draft is
    // published
    expect(await siteSearch('jonathan smythe')).toEqual([
      'Justified Freely',
      'Not Yet Preached',
      'Witnesses',
    ])
    expect(await siteSearch('john smith')).toEqual([])
    // One write for each main document and latest version that names him
    expect(writes.map(sermonCalls)).toEqual([3, 3])

    // The editor's draft of Witnesses keeps its own speaker's text, and stays the latest version
    const witnesses = await latestOf('Witnesses')
    expect(witnesses.version).toMatchObject({
      speaker: speakers['Mike Sortwell'],
      _status: 'draft',
    })
    expect(witnesses.version.searchText).toContain('mike sortwell')
    expect(witnesses.version.searchText).not.toContain('smythe')
    expect(await adminSearch('mike sortwell')).toEqual(['Witnesses'])
    expect((await latestOf('No Condemnation')).version).toMatchObject({
      speaker: speakers['John Smith'],
      _status: 'draft',
    })

    // No versions are added, and they keep everything else, their timestamps included
    const versionsAfter = await allVersions()
    expect(
      versionsAfter.map(({ version, ...v }) => ({ ...v, version: withoutSearchText(version) })),
    ).toEqual(versions.map(({ version, ...v }) => ({ ...v, version: withoutSearchText(version) })))
    // The main documents keep their status and other fields, their updatedAt included, so a
    // pending draft stays newer than its sermon; one that doesn't name him is left alone
    const mainAfter = await mainDocs()
    expect(mainAfter.map((doc) => withoutSearchText(doc))).toEqual(
      main.map((doc) => withoutSearchText(doc)),
    )
    expect(mainAfter.map((doc) => doc._status)).toEqual([
      'published',
      'published',
      'published',
      'draft',
    ])
    const [justified, , noCondemnation] = mainAfter
    expect(justified.searchText).not.toEqual(main[0].searchText)
    expect(noCondemnation).toEqual(main[2])
    // So the admin still shows the editors' drafts as changes waiting to be published: it counts
    // a draft only while it's newer than its sermon
    for (const title of ['No Condemnation', 'Witnesses']) {
      const draft = await latestOf(title)
      const sermon = mainAfter.find((doc) => doc.id === sermons[title])!
      expect(Date.parse(draft.updatedAt), title).toBeGreaterThan(Date.parse(sermon.updatedAt))
    }

    // The import still sees a published sermon's latest version as up to date
    const latest = (
      await payload.find({
        collection: 'sermons',
        draft: true,
        where: { id: { equals: justified.id } },
        select: VERSION_SELECT,
        depth: 0,
        limit: 1,
        overrideAccess: true,
      })
    ).docs[0]
    expect(versionIsBehind(justified, latest)).toBe(false)
  })

  it('does the same for a series', async () => {
    const versions = (await allVersions()).length
    await payload.update({
      collection: 'series',
      id: series['The Gospel of God'],
      data: { title: 'Righteousness Revealed' },
      ...WRITE,
    })

    const named = ['Justified Freely', 'No Condemnation']
    expect(await adminSearch('righteousness revealed')).toEqual(named)
    expect(await adminSearch('gospel of god')).toEqual([])
    expect(await siteSearch('righteousness revealed')).toEqual(named)
    expect(await siteSearch('gospel of god')).toEqual([])
    expect(await allVersions()).toHaveLength(versions)
    // The editor's draft keeps its own speaker, and stays a draft
    const draft = (await latestOf('No Condemnation')).version
    expect(draft).toMatchObject({ speaker: speakers['John Smith'], _status: 'draft' })
    expect(draft.searchText).toContain('jonathan smythe')
    expect((await mainDocs()).map((doc) => doc._status)).toEqual([
      'published',
      'published',
      'published',
      'draft',
    ])
  })

  it('writes nothing when the search text stays the same', async () => {
    const main = await mainDocs()
    const versions = await allVersions()
    const writes = [vi.spyOn(payload.db, 'updateOne'), vi.spyOn(payload.db, 'updateVersion')]
    // Search text is lowercase
    await payload.update({
      collection: 'speakers',
      id: speakers['John Smith'],
      data: { name: 'JONATHAN SMYTHE' },
      ...WRITE,
    })

    expect(writes.map(sermonCalls)).toEqual([0, 0])
    expect(await mainDocs()).toEqual(main)
    expect(await allVersions()).toEqual(versions)
  })

  it('reads the latest versions a page at a time, and reaches all of them', async () => {
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'Guest Speaker', slug: 'guest-speaker' },
      ...WRITE,
    })
    for (let i = 0; i < 55; i++) {
      const date = new Date(Date.UTC(2023, 0, 1 + i, 15)).toISOString()
      await payload.create({
        collection: 'sermons',
        data: {
          title: `Guest Sermon ${i + 1}`,
          slug: sermonSlug(date, `Guest Sermon ${i + 1}`),
          date,
          speaker: speaker.id,
          _status: 'published',
        },
        ...WRITE,
      })
    }
    const reads = vi.spyOn(payload.db, 'findVersions')
    const writes = vi.spyOn(payload.db, 'updateVersion')

    await payload.update({
      collection: 'speakers',
      id: speaker.id,
      data: { name: 'Visiting Preacher' },
      ...WRITE,
    })
    expect(sermonCalls(reads)).toBe(2)
    expect(sermonCalls(writes)).toBe(55)
    expect(new Set(writes.mock.calls.map(([args]) => 'id' in args && args.id)).size).toBe(55)
    expect(await adminSearch('visiting preacher')).toHaveLength(55)
    expect(await adminSearch('guest speaker')).toEqual([])
    // More than the 50 a page holds, so it takes a second page; saving each one takes
    // a while, more when other test files run beside it
  }, 60_000)
})
