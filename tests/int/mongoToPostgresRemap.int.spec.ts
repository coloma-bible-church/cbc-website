// @vitest-environment node
import { ObjectId } from 'mongodb'
import { buildVersionCollectionFields, type FlattenedField, type SanitizedConfig } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  idKey,
  isPendingJob,
  isSimplePreference,
  mongoCollectionName,
  orphanedBy,
  podcastGuidOf,
  publicIdOf,
  remapActivityDocId,
  remapDocument,
  withoutNuls,
  remapJobInput,
  toPlain,
  writeOrder,
  type IdMaps,
} from '@/database/remap'

let config: SanitizedConfig

// Loading the config can take longer than a test's 5 seconds while other test files run
beforeAll(async () => {
  config = await (await import('@/payload.config')).default
})

const oid = () => new ObjectId()
const fieldsOf = (slug: string) => config.collections.find((c) => c.slug === slug)!.flattenedFields
const globalFieldsOf = (slug: string) =>
  config.globals.find((g) => g.slug === slug)!.flattenedFields

/** New ids for documents made up for a test: each collection's, in the order given */
function mapsOf(docs: Record<string, ObjectId[]>): IdMaps {
  return new Map(
    Object.entries(docs).map(([slug, ids]) => [
      slug,
      new Map(ids.map((id, i) => [id.toHexString(), i + 1])),
    ]),
  )
}

const paragraph = (...children: object[]) => ({
  type: 'paragraph',
  version: 1,
  children,
})
const text = (value: string) => ({ type: 'text', text: value, version: 1 })
const lexical = (...children: object[]) => ({
  root: { type: 'root', version: 1, children },
})
const internalLink = (relationTo: string, value: unknown, label: string) => ({
  type: 'link',
  version: 3,
  fields: { linkType: 'internal', newTab: false, doc: { relationTo, value } },
  children: [text(label)],
})

describe('ids and plain values', () => {
  it('reads an id from an ObjectId, a string, a number or a populated document', () => {
    const id = oid()
    expect(idKey(id)).toBe(id.toHexString())
    expect(idKey(id.toHexString())).toBe(id.toHexString())
    expect(idKey(12)).toBe('12')
    expect(idKey({ id: id.toHexString(), title: 'A page' })).toBe(id.toHexString())
    expect(idKey({ _id: id })).toBe(id.toHexString())
    expect(idKey(null)).toBeUndefined()
    expect(idKey({ relationTo: 'pages' })).toBeUndefined()
  })

  it('turns dates and ObjectIds into plain JSON, at any depth', () => {
    const id = oid()
    const when = new Date('2024-03-10T15:00:00.000Z')
    expect(toPlain({ at: when, ids: [id], nested: { n: 3, s: 'x', none: null } })).toEqual({
      at: '2024-03-10T15:00:00.000Z',
      ids: [id.toHexString()],
      nested: { n: 3, s: 'x', none: null },
    })
  })
})

describe('remapping a document', () => {
  it("gives a sermon's references new ids, keeps its data, and takes out deleted ones", () => {
    const [speaker, series, gone, audio, page, deletedPage] = [
      oid(),
      oid(),
      oid(),
      oid(),
      oid(),
      oid(),
    ]
    const sermonId = oid()
    const maps = mapsOf({
      speakers: [oid(), speaker],
      series: [series],
      'sermon-audio': [audio],
      pages: [page],
      sermons: [sermonId],
    })
    const doc = {
      _id: sermonId,
      __v: 0,
      title: 'Grace',
      date: new Date('2024-03-10T15:00:00.000Z'),
      speaker,
      series: gone,
      audio,
      passages: [{ id: '65f0aa', book: 'John', startChapter: 3, startVerse: 16 }],
      bookKeys: [43],
      legacyId: 538,
      outline: lexical(
        paragraph(
          text('See '),
          internalLink('pages', page.toHexString(), 'this page'),
          text(' and '),
          internalLink('pages', deletedPage.toHexString(), 'an old one'),
        ),
      ),
      _status: 'published',
      createdAt: new Date('2024-03-11T00:00:00.000Z'),
      updatedAt: new Date('2024-03-12T00:00:00.000Z'),
      somethingTheConfigDropped: 'x',
    }

    const { data, notes } = remapDocument(fieldsOf('sermons'), doc, { config, maps })

    expect(data).toMatchObject({
      title: 'Grace',
      date: '2024-03-10T15:00:00.000Z',
      speaker: 2,
      series: null,
      audio: 1,
      passages: [{ id: '65f0aa', book: 'John', startChapter: 3, startVerse: 16 }],
      bookKeys: [43],
      legacyId: 538,
      _status: 'published',
      createdAt: '2024-03-11T00:00:00.000Z',
      updatedAt: '2024-03-12T00:00:00.000Z',
    })
    expect(data).not.toHaveProperty('_id')
    expect(data).not.toHaveProperty('__v')
    expect(data).not.toHaveProperty('somethingTheConfigDropped')
    expect(notes.dangling).toEqual(['series', 'outline (rich text) doc'])

    // The link to a page that's still there points at its new id; the other keeps only its text
    const [p] = (data.outline as { root: { children: { children: object[] }[] } }).root.children
    expect(p.children).toEqual(
      [
        text('See '),
        expect.objectContaining({
          type: 'link',
          fields: { linkType: 'internal', newTab: false, doc: { relationTo: 'pages', value: 1 } },
          children: [text('this page')],
        }),
        text(' and '),
        text('an old one'),
        text(''),
      ].filter((node) => !('text' in node) || node.text !== ''),
    )
    expect(notes.richTextRemoved).toBe(1)
  })

  it('remaps references in arrays, groups, named tabs, blocks and polymorphic fields', () => {
    const [media, post, page, category, form] = [oid(), oid(), oid(), oid(), oid()]
    const maps = mapsOf({
      media: [oid(), media],
      posts: [post],
      pages: [oid(), oid(), page],
      categories: [category],
      forms: [form],
    })
    const link = (relationTo: string, value: ObjectId) => ({
      type: 'reference',
      newTab: false,
      reference: { relationTo, value },
      label: 'More',
    })
    const doc = {
      _id: oid(),
      title: 'Home',
      hero: {
        type: 'highImpact',
        media,
        links: [{ id: 'a1', link: link('posts', post) }],
      },
      layout: [
        { id: 'b1', blockType: 'mediaBlock', blockName: 'Photo', media },
        {
          id: 'b2',
          blockType: 'content',
          columns: [{ id: 'c1', size: 'full', enableLink: true, link: link('pages', page) }],
        },
        {
          id: 'b3',
          blockType: 'archive',
          populateBy: 'collection',
          categories: [category, oid()],
          selectedDocs: [{ relationTo: 'posts', value: post }],
        },
        { id: 'b4', blockType: 'formBlock', form },
        { id: 'b5', blockType: 'aBlockTheSiteNoLongerHas' },
      ],
      meta: { title: 'Home', image: media },
    }

    const { data, notes } = remapDocument(fieldsOf('pages'), doc, { config, maps })

    expect(data.hero).toMatchObject({
      media: 2,
      links: [{ id: 'a1', link: { reference: { relationTo: 'posts', value: 1 }, label: 'More' } }],
    })
    expect(data.layout).toEqual([
      expect.objectContaining({ id: 'b1', blockType: 'mediaBlock', blockName: 'Photo', media: 2 }),
      expect.objectContaining({
        blockType: 'content',
        columns: [
          expect.objectContaining({
            link: expect.objectContaining({ reference: { relationTo: 'pages', value: 3 } }),
          }),
        ],
      }),
      expect.objectContaining({
        blockType: 'archive',
        categories: [1],
        selectedDocs: [{ relationTo: 'posts', value: 1 }],
      }),
      expect.objectContaining({ blockType: 'formBlock', form: 1 }),
    ])
    expect(data.meta).toMatchObject({ title: 'Home', image: 2 })
    expect(notes.dangling).toEqual(['layout.categories'])
    expect(notes.unknownBlocks).toEqual(['layout: aBlockTheSiteNoLongerHas'])
  })

  it('remaps uploads inside rich-text blocks, and links inside rich text inside them', () => {
    const [media, page, post] = [oid(), oid(), oid()]
    const maps = mapsOf({ media: [media], pages: [page], posts: [post] })
    const doc = {
      _id: post,
      title: 'News',
      content: lexical(
        {
          type: 'block',
          version: 2,
          fields: { id: 'x1', blockName: '', blockType: 'mediaBlock', media },
        },
        {
          type: 'block',
          version: 2,
          fields: {
            id: 'x2',
            blockType: 'banner',
            style: 'info',
            content: lexical(paragraph(internalLink('pages', page.toHexString(), 'Visit'))),
          },
        },
      ),
    }

    const { data } = remapDocument(fieldsOf('posts'), doc, { config, maps })

    const [mediaBlock, banner] = (
      data.content as { root: { children: { fields: Record<string, unknown> }[] } }
    ).root.children
    expect(mediaBlock.fields).toEqual({
      id: 'x1',
      blockName: '',
      blockType: 'mediaBlock',
      media: 1,
    })
    expect(banner.fields).toMatchObject({ id: 'x2', blockType: 'banner', style: 'info' })
    const bannerLink = (banner.fields.content as { root: { children: { children: object[] }[] } })
      .root.children[0].children[0]
    expect(bannerLink).toMatchObject({ fields: { doc: { relationTo: 'pages', value: 1 } } })
  })

  it('leaves out references to documents not written yet, but not in rich text', () => {
    const [first, second, third, page] = [oid(), oid(), oid(), oid()]
    const maps = mapsOf({ posts: [first, second, third], pages: [page] })
    const doc = {
      _id: second,
      title: 'Second',
      relatedPosts: [first, third],
      content: lexical(paragraph(internalLink('pages', page, 'A page'))),
    }
    const written = (slug: string, id: number) => slug === 'posts' && id <= 2

    const early = remapDocument(fieldsOf('posts'), doc, { config, maps, written })
    expect(early.data.relatedPosts).toEqual([1])
    expect(early.notes.deferred).toBe(1)
    expect(JSON.stringify(early.data.content)).toContain('"value":1')

    const later = remapDocument(fieldsOf('posts'), doc, { config, maps })
    expect(later.data.relatedPosts).toEqual([1, 3])
    expect(later.notes.deferred).toBe(0)
  })

  it("remaps a version's parent and the references in its snapshot", () => {
    const [sermon, speaker] = [oid(), oid()]
    const maps = mapsOf({ sermons: [oid(), sermon], speakers: [speaker] })
    const sermons = config.collections.find((c) => c.slug === 'sermons')!
    const fields = buildVersionCollectionFields(config, sermons, true) as FlattenedField[]
    const version = {
      _id: oid(),
      parent: sermon,
      version: { title: 'Grace', speaker, _status: 'draft', updatedAt: new Date(0) },
      latest: true,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    }
    const { data } = remapDocument(fields, version, { config, maps })
    expect(data).toMatchObject({
      parent: 2,
      latest: true,
      version: {
        title: 'Grace',
        speaker: 1,
        _status: 'draft',
        updatedAt: new Date(0).toISOString(),
      },
    })
  })

  it('remaps the links in a global', () => {
    const page = oid()
    const maps = mapsOf({ pages: [page] })
    const doc = {
      _id: oid(),
      globalType: 'header',
      navItems: [
        {
          id: 'n1',
          link: {
            type: 'reference',
            reference: { relationTo: 'pages', value: page },
            label: 'About',
          },
        },
        { id: 'n2', link: { type: 'custom', url: 'https://example.org', label: 'Elsewhere' } },
      ],
    }
    const { data } = remapDocument(globalFieldsOf('header'), doc, { config, maps })
    expect(data).not.toHaveProperty('globalType')
    expect(data.navItems).toEqual([
      expect.objectContaining({
        link: expect.objectContaining({ reference: { relationTo: 'pages', value: 1 } }),
      }),
      expect.objectContaining({
        link: expect.objectContaining({ url: 'https://example.org', type: 'custom' }),
      }),
    ])
  })

  it("remaps a recording's twin and who confirmed its speaker, and keeps its file", () => {
    const [recording, twin, speaker, user] = [oid(), oid(), oid(), oid()]
    const maps = mapsOf({ 'sermon-audio': [twin, recording], speakers: [speaker], users: [user] })
    const doc = {
      _id: recording,
      filename: 'sermon.mp3',
      mimeType: 'audio/mpeg',
      filesize: 12345678,
      url: '/api/sermon-audio/file/sermon.mp3',
      duration: 1800.5,
      publicId: '0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e',
      possibleDuplicateOf: twin,
      speakerConfirmed: { speaker, by: user, at: new Date(0) },
    }
    const { data } = remapDocument(fieldsOf('sermon-audio'), doc, { config, maps })
    expect(data).toMatchObject({
      filename: 'sermon.mp3',
      mimeType: 'audio/mpeg',
      filesize: 12345678,
      url: '/api/sermon-audio/file/sermon.mp3',
      duration: 1800.5,
      publicId: '0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e',
      possibleDuplicateOf: 1,
      speakerConfirmed: { speaker: 1, by: 1, at: new Date(0).toISOString() },
    })
  })

  it("keeps an account's password hash and lockout as they are, so signing in still works", () => {
    const user = oid()
    const doc = {
      _id: user,
      email: 'ann@example.com',
      name: 'Ann',
      roles: ['admin'],
      hash: 'abc123',
      salt: 'def456',
      loginAttempts: 2,
      lockUntil: new Date('2030-01-01T00:00:00.000Z'),
      sessions: [{ id: 's1', createdAt: new Date(0), expiresAt: new Date(1000) }],
    }
    const { data } = remapDocument(fieldsOf('users'), doc, {
      config,
      maps: mapsOf({ users: [user] }),
    })
    expect(data).toMatchObject({
      email: 'ann@example.com',
      roles: ['admin'],
      hash: 'abc123',
      salt: 'def456',
      loginAttempts: 2,
      lockUntil: '2030-01-01T00:00:00.000Z',
      sessions: [
        { id: 's1', createdAt: new Date(0).toISOString(), expiresAt: new Date(1000).toISOString() },
      ],
    })
  })

  it('remaps folders within folders, and the folder a media file is in', () => {
    const [outer, inner, media] = [oid(), oid(), oid()]
    const maps = mapsOf({ 'payload-folders': [outer, inner], media: [media] })
    expect(
      remapDocument(
        fieldsOf('payload-folders'),
        { _id: inner, name: 'Inner', folder: outer, folderType: ['media'] },
        { config, maps },
      ).data,
    ).toMatchObject({ name: 'Inner', folder: 1, folderType: ['media'] })
    expect(
      remapDocument(fieldsOf('media'), { _id: media, alt: 'A', folder: inner }, { config, maps })
        .data,
    ).toMatchObject({ alt: 'A', folder: 2 })
  })

  it('gives array rows and blocks ids of their own, as PostgreSQL keeps each by its id', () => {
    const rowIds = new Set<string>()
    const passages = () => [{ id: 'abc', book: 'John' }, { book: 'Rom' }]
    const first = { _id: oid(), title: 'One', passages: passages() }
    const second = { _id: oid(), title: 'Two', passages: passages() }
    const a = remapDocument(fieldsOf('sermons'), first, { config, maps: mapsOf({}), rowIds })
    const b = remapDocument(fieldsOf('sermons'), second, { config, maps: mapsOf({}), rowIds })
    const ids = [a, b].flatMap(({ data }) => (data.passages as { id: string }[]).map((p) => p.id))
    expect(ids[0]).toBe('abc')
    expect(new Set(ids).size).toBe(4)
    // Written back, so remapping the document again gives the same rows
    const again = remapDocument(fieldsOf('sermons'), second, { config, maps: mapsOf({}) })
    expect(again.data.passages).toEqual(b.data.passages)
  })

  it('takes one value where a field now takes several', () => {
    const category = oid()
    const { data } = remapDocument(
      fieldsOf('posts'),
      { _id: oid(), title: 'x', categories: category },
      { config, maps: mapsOf({ categories: [category] }) },
    )
    expect(data.categories).toEqual([1])
  })

  it("says which documents can't be kept because something they need is gone", () => {
    const recording = oid()
    const maps = mapsOf({ 'sermon-audio': [] })
    const voiceprint = { _id: oid(), recording, model: 'abc', slicing: 'v1' }
    const fields = fieldsOf('voiceprints')
    const { notes } = remapDocument(fields, voiceprint, { config, maps })
    expect(orphanedBy(fields, voiceprint, notes, false)).toBe('recording')

    // A sermon whose speaker is gone just loses its speaker
    const sermon = { _id: oid(), title: 'x', speaker: oid() }
    const sermonNotes = remapDocument(fieldsOf('sermons'), sermon, { config, maps }).notes
    expect(orphanedBy(fieldsOf('sermons'), sermon, sermonNotes, true)).toBeUndefined()

    const preference = {
      _id: oid(),
      user: { relationTo: 'users', value: oid() },
      key: 'nav',
      value: {},
    }
    const prefNotes = remapDocument(fieldsOf('payload-preferences'), preference, {
      config,
      maps: mapsOf({ users: [] }),
    }).notes
    expect(orphanedBy(fieldsOf('payload-preferences'), preference, prefNotes, false)).toBe('user')
  })
})

describe('what a few collections need besides their references', () => {
  it('gives each sermon the guid the podcast feed gave it on MongoDB', () => {
    const id = oid()
    expect(podcastGuidOf({ _id: id, legacyId: 538 })).toBe('cbc-sermon-538')
    expect(podcastGuidOf({ _id: id })).toBe(`cbc-sermon-${id.toHexString()}`)
    expect(podcastGuidOf({ _id: id, legacyId: null })).toBe(`cbc-sermon-${id.toHexString()}`)
    expect(podcastGuidOf({ _id: id, legacyId: 538, podcastGuid: 'cbc-sermon-uuid' })).toBe(
      'cbc-sermon-uuid',
    )
  })

  it('takes NUL characters out of text and keys, which PostgreSQL can’t store, and counts them', () => {
    const notes = { nulsRemoved: 0 }
    const when = new Date('2012-03-25T15:00:00.000Z')
    expect(
      withoutNuls(
        {
          album: 'Sermons\u0000\u0000',
          tags: ['a\u0000', 'b'],
          'odd\u0000key': 1,
          when,
          none: null,
        },
        notes,
      ),
    ).toEqual({ album: 'Sermons', tags: ['a', 'b'], oddkey: 1, when, none: null })
    expect(notes.nulsRemoved).toBe(4)
    // Text without any comes back as it was
    expect(withoutNuls('Grace', notes)).toBe('Grace')
    expect(notes.nulsRemoved).toBe(4)
  })

  it('keeps each recording’s public id, and gives one to a recording that has none', () => {
    const id = oid()
    const uuid = '0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e'
    expect(publicIdOf({ _id: id, publicId: uuid })).toBe(uuid)
    // Saved before there were public ids, which the site hadn't started since to give it one
    const fresh = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    for (const publicId of [undefined, null, '']) {
      expect(publicIdOf({ _id: id, publicId })).toMatch(fresh)
    }
    expect(publicIdOf({ _id: id })).not.toBe(publicIdOf({ _id: id }))
  })

  it("changes an activity entry's item id to the item's new id, or null if it's gone", () => {
    const [sermon, gone] = [oid(), oid()]
    const maps = mapsOf({ sermons: [oid(), sermon] })
    expect(remapActivityDocId({ itemType: 'sermons', docId: sermon.toHexString() }, maps)).toBe('2')
    expect(remapActivityDocId({ itemType: 'sermons', docId: gone.toHexString() }, maps)).toBeNull()
    expect(remapActivityDocId({ itemType: 'header', docId: null }, maps)).toBeNull()
    expect(remapActivityDocId({ itemType: null, docId: null }, maps)).toBeNull()
    expect(remapActivityDocId({ action: 'signed-in' }, maps)).toBeUndefined()
  })

  it('copies only scheduled publishing still to happen, with the new ids', () => {
    const [sermon, user] = [oid(), oid()]
    const maps = mapsOf({ sermons: [oid(), sermon], users: [user] })
    expect(isPendingJob({ completedAt: null, hasError: false })).toBe(true)
    expect(isPendingJob({ completedAt: new Date() })).toBe(false)
    expect(isPendingJob({ hasError: true })).toBe(false)

    const input = {
      type: 'publish',
      doc: { relationTo: 'sermons', value: sermon.toHexString() },
      user: { relationTo: 'users', value: user.toHexString() },
    }
    expect(remapJobInput(input, maps)).toEqual({
      type: 'publish',
      doc: { relationTo: 'sermons', value: '2' },
      user: { relationTo: 'users', value: 1 },
    })
    expect(
      remapJobInput({ ...input, doc: { relationTo: 'sermons', value: oid().toHexString() } }, maps),
    ).toBeUndefined()
    expect(
      remapJobInput({ ...input, user: { relationTo: 'users', value: oid() } }, maps),
    ).toMatchObject({ user: null })
  })

  it('copies admin preferences unless they name a document', () => {
    expect(
      isSimplePreference({
        key: 'sermons-list',
        value: { limit: 25, columns: [{ accessor: 'title' }] },
      }),
    ).toBe(true)
    expect(
      isSimplePreference({ key: `collection-sermons-${oid().toHexString()}`, value: {} }),
    ).toBe(false)
    expect(isSimplePreference({ key: 'nav', value: { open: [oid()] } })).toBe(false)
  })
})

describe('where MongoDB keeps each collection, and the order to copy them in', () => {
  it('names collections as Mongoose does', () => {
    expect(mongoCollectionName('sermons')).toBe('sermons')
    expect(mongoCollectionName('sermon-audio')).toBe('sermon-audios')
    expect(mongoCollectionName('media')).toBe('media')
    expect(mongoCollectionName('series')).toBe('series')
    expect(mongoCollectionName('activity')).toBe('activities')
    expect(mongoCollectionName('search')).toBe('searches')
    expect(mongoCollectionName('categories')).toBe('categories')
    expect(mongoCollectionName('payload-preferences')).toBe('payload-preferences')
    expect(mongoCollectionName('payload-kv')).toBe('payload-kvs')
  })

  it('copies what documents point at before them', () => {
    const order = writeOrder(config.collections, config)
    const before = (a: string, b: string) => expect(order.indexOf(a)).toBeLessThan(order.indexOf(b))
    expect(new Set(order)).toEqual(new Set(config.collections.map((c) => c.slug)))
    before('payload-folders', 'media')
    before('media', 'speakers')
    before('speakers', 'sermons')
    before('series', 'sermons')
    before('sermon-audio', 'sermons')
    before('sermon-audio', 'voiceprints')
    before('users', 'sermon-audio')
    before('forms', 'form-submissions')
    before('sermons', 'old-site-records')
  })
})
