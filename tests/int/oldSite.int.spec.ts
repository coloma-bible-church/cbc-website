// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'
import { importContext, SKIP_RECORDINGS, unusedRecordings } from '@/sermons/importMapping'
import {
  cmsExportOf,
  fileTagsOf,
  oldFileIds,
  oldFileName,
  oldSiteRecords,
  searchTextOf,
  sermonFileNames,
  type OldSiteExport,
  type OldSitePage,
} from '@/sermons/oldSite'
import { startTestPayload } from '../helpers/testPayload'

// Pages as scripts/export-old-site.js saves them, cut down
const filePage = (name: string, extra: Partial<OldSitePage> = {}): OldSitePage => ({
  list: {
    id: '1',
    listed: { 'File Name': name, 'File Type': 'Audio', Size: '29 MB' },
    links: [`https://cpmfiles1.com/colomabible.org/${name}`, '/admin/files/edit/1'],
  },
  form: [{ name: 'name', value: name.replace(/\.\w+$/, '') }],
  info: [`Filename: ${name}`, 'Uploaded By: Pat Example', 'Upload Date: 2021-09-19'],
  ...extra,
})
const sermonPage = (title: string, audio = '0'): OldSitePage => ({
  list: { id: '1', listed: { 'Sermon Title': title, Status: 'Published' }, statusClass: 'publish' },
  form: [
    { name: 'title', value: title },
    { name: 'speaker', value: 'user_2', label: 'Gregg Searles' },
    { name: 'audio', value: audio, label: audio === '0' ? 'Choose Audio' : 'a recording' },
    { name: 'feature', value: '1', checked: false },
  ],
  info: [],
})

const dump: OldSiteExport = {
  started: '2026-10-29T22:00:00.000Z',
  finished: '2026-10-29T22:27:00.000Z',
  sermons: {
    '538': sermonPage('Sunday Morning Sermon on the Mount', '631'),
    '15': sermonPage('  The   Submissive Wife ', '20'),
    '999': sermonPage('No recording'),
  },
  files: {
    '631': filePage('5-16-2021-a-m.mp3'),
    '637': filePage('5_16_21-a-m.mp3'),
    '20': filePage('2013-9-8-p-m.mp3'),
    '995': filePage('2025-07-20t141024z.m4a'),
    '994': filePage('2025-07-20t141024z.m4a'),
    '1': filePage('sample-audio.mp3'),
    '50': filePage('bulletin.pdf'),
    '51': filePage('', {
      info: [],
      list: { links: ['https://cpmfiles1.com/colomabible.org/a%20b.mp3'] },
    }),
  },
}

describe('the old site’s export', () => {
  it('reads a file’s name from its page, or else from its link', () => {
    expect(oldFileName(dump.files['637'])).toBe('5_16_21-a-m.mp3')
    expect(oldFileName(dump.files['51'])).toBe('a b.mp3')
    expect(oldFileName({})).toBeUndefined()
  })

  it('makes a record of every page, sermons first, in old id order', () => {
    const records = oldSiteRecords(dump)
    expect(records.map((r) => `${r.kind} ${r.oldId}`)).toEqual([
      'sermon 15',
      'sermon 538',
      'sermon 999',
      'file 1',
      'file 20',
      'file 50',
      'file 51',
      'file 631',
      'file 637',
      'file 994',
      'file 995',
    ])
    expect(records[0]).toEqual({
      kind: 'sermon',
      oldId: 15,
      title: 'The Submissive Wife',
      data: dump.sermons['15'],
    })
    expect(records.find((r) => r.oldId === 637)?.title).toBe('5_16_21-a-m.mp3')
  })

  it('gives each file name its lowest old id', () => {
    const ids = oldFileIds(dump)
    expect(ids.get('2025-07-20t141024z.m4a')).toBe(994)
    expect(ids.get('5_16_21-a-m.mp3')).toBe(637)
  })

  it('knows which files the sermons give as their audio', () => {
    expect([...sermonFileNames(dump)].sort()).toEqual(['2013-9-8-p-m.mp3', '5-16-2021-a-m.mp3'])
  })

  it('brings over each recording no sermon gives, once, but not the example or other files', () => {
    expect(SKIP_RECORDINGS).toContain('sample-audio.mp3')
    // With only the example skipped, as the list started: the real list also names duplicates
    expect(unusedRecordings(oldFileIds(dump), sermonFileNames(dump), ['sample-audio.mp3'])).toEqual(
      [
        { fileName: '5_16_21-a-m.mp3', oldId: 637 },
        { fileName: '2025-07-20t141024z.m4a', oldId: 994 },
      ],
    )
    // Names are matched without regard to case, as Windows and the old site treat them
    expect(
      unusedRecordings(new Map([['Sample-Audio.MP3', 1]]), new Set(), ['sample-audio.mp3']),
    ).toEqual([])
  })

  it('makes searchable text of every string in a record, once each and without markup', () => {
    expect(
      searchTextOf('Title', { a: ['<p>One&nbsp;<b>two</b></p>', 'Title'], b: { c: 3, d: 'x' } }),
    ).toBe('Title | One two | x')
    // As the old notes have them, so a search for "Paul’s" or "Q&A" finds them
    expect(searchTextOf('Paul&rsquo;s Q&amp;A &#8212; &#x2019; &bogus;')).toBe(
      'Paul’s Q&A — ’ &bogus;',
    )
  })

  it('gives the import its inputs, as the older export and audio records had them', () => {
    const page: OldSitePage = {
      list: { id: '180', listed: { Status: 'Published' }, statusClass: 'publish' },
      form: [
        { name: 'id', value: '180' },
        { name: 'title', value: ' Would God Say &quot;Close the Doors&quot;? ' },
        { name: 'date', value: '2016-01-10' },
        { name: 'description', value: 'Exposition of Malachi ' },
        { name: 'passages[book][]', value: 'Malachi', label: 'Malachi' },
        { name: 'passages[start_chapter][]', value: '1' },
        { name: 'passages[start_verse][]', value: '6' },
        { name: 'passages[end_chapter][]', value: '1' },
        { name: 'passages[end_verse][]?>', value: '14' },
        { name: 'passages[book][]', value: 'John', label: 'John' },
        { name: 'passages[start_chapter][]', value: '' },
        { name: 'passages[start_verse][]', value: '' },
        { name: 'passages[end_chapter][]', value: '' },
        { name: 'passages[end_verse][]?>', value: '' },
        { name: 'meta_tags', value: '' },
        { name: 'tags[]', value: '13', label: 'Sermons' },
        { name: 'tags[]', value: '19', label: 'Gospel' },
        { name: 'speaker', value: '0', label: 'Choose a Speaker' },
        { name: 'category[]', value: '10', label: 'Reformers' },
        { name: 'series', value: '0', label: 'Choose a Series' },
        { name: 'content', value: '<p>Notes</p>' },
        { name: 'audio', value: '631', label: '5-16-2021 a.m' },
        { name: 'status', value: 'publish' },
      ],
      info: [],
    }
    const skipped: OldSitePage = {
      list: { id: '470', unlisted: true },
      form: [
        { name: 'id', value: '470' },
        { name: 'title', value: 'Christ: The Power Behind the Miracle' },
        { name: 'date', value: '2019-10-20' },
        { name: 'audio', value: '0', label: 'Choose Audio' },
        { name: 'status', value: 'draft' },
      ],
    }
    const { data, audio } = cmsExportOf({
      finished: '2026-10-29T22:27:00.000Z',
      sermons: { '180': page, '470': skipped },
      files: { '631': filePage('5-16-2021-a-m.mp3'), '50': filePage('bulletin.pdf') },
    })
    expect(data.exportedAt).toBe('2026-10-29T22:27:00.000Z')
    expect(data.list).toEqual([
      { id: '180', status: 'Published' },
      { id: '470', status: 'Draft' },
    ])
    expect(data.details['180']).toEqual({
      title: 'Would God Say "Close the Doors"?',
      date: '2016-01-10',
      description: 'Exposition of Malachi',
      passages: [
        {
          book: 'Malachi',
          start: { chapter: '1', verse: '6' },
          end: { chapter: '1', verse: '14' },
        },
        { book: 'John', start: { chapter: '', verse: '' }, end: { chapter: '', verse: '' } },
      ],
      speaker: '',
      topic: 'Reformers',
      series: '',
      audioId: '631',
      tags: 'Sermons, Gospel',
      content: '<p>Notes</p>',
    })
    expect(data.details['470']).toMatchObject({ audioId: '', passages: [], speaker: '' })
    expect(audio.get('631')).toEqual({
      fileName: '5-16-2021-a-m.mp3',
      audioDownloadUrl: 'https://cpmfiles1.com/colomabible.org/5-16-2021-a-m.mp3',
    })
    expect(audio.get('50')?.fileName).toBe('bulletin.pdf')
  })

  it('keeps every tag a recording has, with pictures as their size and times as text', () => {
    const tags = fileTagsOf({
      format: {
        container: 'MPEG',
        bitrate: 128000,
        duration: undefined,
        trackInfo: [{}],
        creationTime: new Date('2025-07-20T14:10:24Z'),
      },
      native: {
        'ID3v2.3': [
          { id: 'TPE1', value: 'Robert Pruitt' },
          { id: 'APIC', value: { format: 'image/jpeg', data: new Uint8Array(5) } },
          { id: 'TXXX:count', value: BigInt(3) },
        ],
      },
    })
    expect(tags).toEqual({
      format: { container: 'MPEG', bitrate: 128000, creationTime: '2025-07-20T14:10:24.000Z' },
      tags: {
        'ID3v2.3': [
          { id: 'TPE1', value: 'Robert Pruitt' },
          { id: 'APIC', value: { format: 'image/jpeg', data: '(5 bytes)' } },
          { id: 'TXXX:count', value: 3 },
        ],
      },
    })
  })
})

describe('old-site records', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('oldSite'))
    // The first account is the admin; the next has the Sermons role, which reads the records
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', name: 'Ada Admin', password: 'test-password-1' },
    })
    editor = await payload.create({
      collection: 'users',
      data: {
        email: 'editor@example.test',
        name: 'Ed Editor',
        password: 'test-password-1',
        roles: ['sermons'],
      },
    })
  })

  afterAll(async () => {
    await stop?.()
  })

  const record = {
    kind: 'file' as const,
    oldId: 637,
    title: '5_16_21-a-m.mp3',
    data: dump.files['637'],
    fileTags: { tags: { 'ID3v2.3': [{ id: 'TPE1', value: 'Robert Pruitt' }] } },
  }

  it('are written by the import, which can search everything in them', async () => {
    const doc = await payload.create({
      collection: 'old-site-records',
      data: record,
      overrideAccess: true,
      context: importContext(),
    })
    expect(doc.searchText).toContain('Uploaded By: Pat Example')
    expect(doc.searchText).toContain('Robert Pruitt')
    const { docs } = await payload.find({
      collection: 'old-site-records',
      where: { searchText: { like: 'pruitt' } },
      overrideAccess: false,
      user: editor,
    })
    expect(docs.map((d) => d.oldId)).toEqual([637])

    // A change to some fields keeps the rest searchable
    const updated = await payload.update({
      collection: 'old-site-records',
      id: doc.id,
      data: { title: '5_16_21 a.m.mp3' },
      overrideAccess: true,
      context: importContext(),
    })
    expect(updated.searchText).toContain('5_16_21 a.m.mp3')
    expect(updated.searchText).toContain('Robert Pruitt')
    expect(updated.searchText).toContain('Pat Example')
  })

  it('show their json fields without the code editor, which loads from another website', () => {
    const { fields } = payload.config.collections.find(({ slug }) => slug === 'old-site-records')!
    const json = fields.filter((field) => field.type === 'json')
    expect(json).toHaveLength(2)
    for (const field of json) {
      expect(field.admin?.components?.Field, field.name).toBe(
        '@/collections/OldSiteData#OldSiteData',
      )
    }
  })

  it('are read-only in the admin, and hidden from everyone else', async () => {
    await expect(
      payload.create({
        collection: 'old-site-records',
        data: record,
        overrideAccess: false,
        user: editor,
      }),
    ).rejects.toThrow()
    const { docs } = await payload.find({
      collection: 'old-site-records',
      overrideAccess: false,
      user: editor,
    })
    await expect(
      payload.update({
        collection: 'old-site-records',
        id: docs[0].id,
        data: { title: 'changed' },
        overrideAccess: false,
        user: editor,
      }),
    ).rejects.toThrow()
    await expect(
      payload.delete({
        collection: 'old-site-records',
        id: docs[0].id,
        overrideAccess: false,
        user: editor,
      }),
    ).rejects.toThrow()
    await expect(
      payload.find({ collection: 'old-site-records', overrideAccess: false }),
    ).rejects.toThrow()
    // Nor anyone whose roles don't read them
    const office = await payload.create({
      collection: 'users',
      data: {
        email: 'office@example.test',
        name: 'Olive Office',
        password: 'test-password-1',
        roles: ['office'],
      },
    })
    await expect(
      payload.find({ collection: 'old-site-records', overrideAccess: false, user: office }),
    ).rejects.toThrow()
  })
})
