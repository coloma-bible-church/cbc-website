import { randomBytes } from 'crypto'
import type { CollectionSlug, Payload } from 'payload'

import { isSimplePreference } from '@/database/remap'
import type { SermonAudio } from '@/payload-types'

/** Every seeded account's password, which must still work after the copy */
export const COPY_PASSWORD = 'correct horse battery staple'
// A sermon made after the podcast guid was stored, which keeps it
export const STORED_GUID = 'cbc-sermon-6f1c2b4e-3c1d-4f7a-9a51-0d2b8f3e9c11'
const LATER = '2099-01-01T00:00:00.000Z'

/** What the test needs to know about the seeded site, to check the copy against it */
export type CopyFacts = {
  /** Whether the site was on MongoDB, which keeps references to deleted documents */
  mongo: boolean
  /** Each collection's documents, and each versioned collection's versions */
  counts: Record<string, number>
  versions: Record<string, number>
  /** Documents the copy is to leave out, by collection */
  leftOut: Record<string, number>
  /** Each sermon's podcast guid on the seeded site, by title */
  guids: Record<string, string>
  /**
   * Each recording's id and public id on the seeded site, by file name. Its address is made from
   * its public id, or, for one saved before there were public ids, its id.
   */
  recordings: Record<string, { id: string; publicId: string | null }>
}

type Id = number | string

// Payload gives each array row and block an id as it saves
const rowId = () => randomBytes(12).toString('hex')

const text = (value: string) => ({
  type: 'text',
  text: value,
  format: 0,
  style: '',
  mode: 'normal',
  detail: 0,
  version: 1,
})
const paragraph = (...children: object[]) => ({
  type: 'paragraph',
  format: '',
  indent: 0,
  version: 1,
  direction: 'ltr',
  textFormat: 0,
  children,
})
const lexical = (...children: object[]) => ({
  root: { type: 'root', format: '', indent: 0, version: 1, direction: 'ltr', children },
})
const link = (relationTo: string, value: Id, label: string) => ({
  type: 'link',
  format: '',
  indent: 0,
  version: 3,
  direction: 'ltr',
  id: `link-${label.replace(/\W/g, '')}`,
  fields: { linkType: 'internal', newTab: false, doc: { relationTo, value } },
  children: [text(label)],
})
const reference = (relationTo: string, value: Id, label: string) => ({
  type: 'reference',
  newTab: false,
  reference: { relationTo, value },
  label,
})

/**
 * A small site with every kind of document and reference the copy to PostgreSQL has to handle,
 * written straight to the database as the site would have left it. On MongoDB it also has what
 * only MongoDB keeps: references to documents deleted since.
 */
export async function seedForCopy(payload: Payload): Promise<CopyFacts> {
  const mongo = payload.db.name === 'mongoose'
  const create = async (collection: string, data: Record<string, unknown>) =>
    (await payload.db.create({ collection: collection as CollectionSlug, data })) as { id: Id }
  const remove = (collection: string, id: Id) =>
    payload.db.deleteOne({
      collection: collection as CollectionSlug,
      where: { id: { equals: id } },
    })
  const version = (collection: string, parent: Id, data: object, at: string) =>
    payload.db.createVersion({
      collectionSlug: collection as CollectionSlug,
      parent,
      versionData: { ...data, createdAt: at, updatedAt: at } as never,
      autosave: false,
      createdAt: at,
      updatedAt: at,
    })
  const leftOut: Record<string, number> = {}

  // Accounts, through Payload, so their passwords are hashed as the site does it
  const admin = await payload.create({
    collection: 'users',
    data: {
      email: 'admin@example.com',
      password: COPY_PASSWORD,
      name: 'Ann Admin',
      roles: ['admin'],
    },
  })
  const editor = await payload.create({
    collection: 'users',
    data: {
      email: 'editor@example.com',
      password: COPY_PASSWORD,
      name: 'Ed Editor',
      roles: ['editor'],
    },
  })
  // Two wrong passwords so far, which must stay counted
  await payload.db.updateOne({ collection: 'users', id: editor.id, data: { loginAttempts: 2 } })

  const photos = await create('payload-folders', { name: 'Photos', folderType: ['media'] })
  const year = await create('payload-folders', {
    name: '2024',
    folderType: ['media'],
    folder: photos.id,
  })
  const media = await create('media', {
    alt: 'Pastor',
    filename: 'pastor.jpg',
    mimeType: 'image/jpeg',
    filesize: 1000,
    width: 100,
    height: 100,
    url: '/api/media/file/pastor.jpg',
    folder: year.id,
    sizes: {
      thumbnail: {
        url: '/api/media/file/pastor-300x300.jpg',
        width: 300,
        height: 300,
        mimeType: 'image/jpeg',
        filesize: 500,
        filename: 'pastor-300x300.jpg',
      },
    },
  })
  const john = await create('speakers', { name: 'John Smith', slug: 'john-smith', photo: media.id })
  const gone = await create('speakers', { name: 'Gone Speaker', slug: 'gone-speaker' })
  const romans = await create('series', { title: 'Romans', slug: 'romans', image: media.id })
  const recording = await create('sermon-audio', {
    filename: '2024-03-10.mp3',
    mimeType: 'audio/mpeg',
    filesize: 1234567,
    duration: 1800,
    url: '/api/sermon-audio/file/2024-03-10.mp3',
    legacyId: 4512,
    publicId: '3b8f1d2c-6a4e-4f9b-8c7d-2e1f0a9b8c7d',
    // Where a browser upload's file is in storage: <prefix>/<_objectKey>/<filename>
    prefix: 'uploads',
    _objectKey: '0b7e7c1a-4d2f-4a8e-9c3b-5f6a7d8e9f01',
  })
  // Saved before there were public ids, so without one: on MongoDB, without the field at all, as
  // every recording on the live site was until the site gave it one as it started
  const twin = await create('sermon-audio', {
    filename: '2024-03-10-copy.mp3',
    mimeType: 'audio/mpeg',
    filesize: 1234500,
    duration: 1801,
    url: '/api/sermon-audio/file/2024-03-10-copy.mp3',
    possibleDuplicateOf: recording.id,
    speakerConfirmed: { speaker: john.id, by: admin.id, at: '2024-03-12T00:00:00.000Z' },
  })
  await create('voiceprints', {
    recording: recording.id,
    model: 'model',
    slicing: 'v1',
    voice: 'AAAA',
  })
  const news = await create('categories', { title: 'News', slug: 'news' })

  const contact = await create('forms', {
    title: 'Contact',
    fields: [{ id: rowId(), blockType: 'text', name: 'name', label: 'Name', required: true }],
    submitButtonLabel: 'Send',
    confirmationType: 'message',
    confirmationMessage: lexical(paragraph(text('Thank you'))),
  })
  await create('form-submissions', {
    form: contact.id,
    submissionData: [{ id: rowId(), field: 'name', value: 'A visitor' }],
  })

  // Each post points at the other: the first at one written after it
  const postData = (title: string, slug: string) => ({
    title,
    slug,
    _status: 'published',
    heroImage: media.id,
    categories: [news.id],
    authors: [admin.id],
    publishedAt: '2024-03-01T00:00:00.000Z',
  })
  const first = await create('posts', postData('First news', 'first-news'))
  const second = await create('posts', {
    ...postData('Second news', 'second-news'),
    relatedPosts: [first.id],
  })
  await payload.db.updateOne({
    collection: 'posts',
    id: first.id,
    data: { relatedPosts: [second.id] },
  })

  const about = await create('pages', {
    title: 'About',
    slug: 'about',
    _status: 'published',
    hero: {
      type: 'lowImpact',
      media: media.id,
      links: [{ id: rowId(), link: reference('posts', first.id, 'News') }],
    },
    layout: [
      { id: rowId(), blockType: 'mediaBlock', media: media.id },
      {
        id: rowId(),
        blockType: 'content',
        columns: [
          {
            id: rowId(),
            size: 'full',
            enableLink: true,
            link: reference('posts', second.id, 'More'),
          },
        ],
      },
      {
        id: rowId(),
        blockType: 'archive',
        populateBy: 'collection',
        relationTo: 'posts',
        categories: [news.id],
      },
      { id: rowId(), blockType: 'formBlock', form: contact.id },
    ],
    meta: { title: 'About us', image: media.id },
  })
  await version(
    'pages',
    about.id,
    { title: 'About', _status: 'published' },
    '2024-03-02T00:00:00.000Z',
  )

  // The first post's text links to the page and shows the photo
  const content = lexical(paragraph(text('Read '), link('pages', about.id, 'about us')), {
    type: 'block',
    format: '',
    version: 2,
    fields: { id: 'photo-block', blockName: '', blockType: 'mediaBlock', media: media.id },
  })
  await payload.db.updateOne({ collection: 'posts', id: first.id, data: { content } })
  await payload.db.updateOne({
    collection: 'posts',
    id: second.id,
    data: { content: lexical(paragraph(text('More news'))) },
  })
  for (const post of [first, second]) {
    await version(
      'posts',
      post.id,
      { title: 'A post', _status: 'published' },
      '2024-03-03T00:00:00.000Z',
    )
  }

  // Sermons: one from the old site, one made on MongoDB before guids were stored, one after
  const sermon = (title: string, extra: Record<string, unknown>) => ({
    title,
    slug: `2024-03-10-${title.toLowerCase()}`,
    date: '2024-03-10T15:00:00.000Z',
    service: 'morning',
    _status: 'published',
    ...extra,
  })
  const graceData = sermon('Grace', {
    speaker: john.id,
    series: romans.id,
    audio: recording.id,
    passages: [{ id: rowId(), book: 'John', startChapter: 3, startVerse: 16 }],
    passageLabel: 'John 3:16',
    bookKeys: [43],
    chapterKeys: [43003],
    legacyId: 538,
    outline: lexical(paragraph(text('Point one, see '), link('pages', about.id, 'the page'))),
  })
  const grace = await create('sermons', graceData)
  await version(
    'sermons',
    grace.id,
    { ...graceData, title: 'Grace (draft)', _status: 'draft' },
    '2024-03-01T00:00:00.000Z',
  )
  await version('sermons', grace.id, graceData, '2024-03-11T00:00:00.000Z')
  const faithData = sermon('Faith', {
    speaker: gone.id,
    audio: twin.id,
    date: '2024-03-17T15:00:00.000Z',
  })
  const faith = await create('sermons', faithData)
  await version('sermons', faith.id, faithData, '2024-03-18T00:00:00.000Z')
  const hopeData = sermon('Hope', {
    _status: 'draft',
    podcastGuid: STORED_GUID,
    date: '2024-03-24T15:00:00.000Z',
  })
  const hope = await create('sermons', hopeData)
  await version('sermons', hope.id, hopeData, '2024-03-19T00:00:00.000Z')
  // Deleted outside Payload, so its version and its scheduled publishing stay behind
  const doomed = await create('sermons', sermon('Doomed', { date: '2024-03-31T15:00:00.000Z' }))
  await version('sermons', doomed.id, { title: 'Doomed' }, '2024-03-20T00:00:00.000Z')

  await create('old-site-records', {
    kind: 'sermon',
    oldId: 538,
    title: 'Grace',
    sermon: grace.id,
    // A recording's tags as the old site read them, padded with NUL characters
    data: { title: 'Grace', views: 12, tags: ['a', 'b'], album: 'Sermons\u0000\u0000\u0000' },
  })
  await create('old-site-records', {
    kind: 'file',
    oldId: 4512,
    title: '2024-03-10.mp3',
    recording: recording.id,
  })
  await create('groupme-posts', {
    text: 'Service at 10',
    summary: 'Service at 10',
    outcome: 'sent',
    postedBy: admin.id,
  })
  await create('redirects', { from: '/old-about', to: reference('pages', about.id, '') })

  // Scheduled publishing, as the admin queues it; a finished job; one for the deleted sermon
  const job = (doc: Id, extra: Record<string, unknown> = {}) =>
    create('payload-jobs', {
      taskSlug: 'schedulePublish',
      queue: 'default',
      waitUntil: LATER,
      input: {
        type: 'publish',
        doc: { relationTo: 'sermons', value: String(doc) },
        user: { relationTo: 'users', value: admin.id },
      },
      ...extra,
    })
  await job(hope.id)
  await job(grace.id, {
    completedAt: '2024-03-10T00:00:00.000Z',
    waitUntil: '2024-03-10T00:00:00.000Z',
  })
  await job(doomed.id)
  leftOut['payload-jobs'] = 2

  const preferences = [
    { key: 'sermons-list', value: { limit: 25, columns: [{ accessor: 'title', active: true }] } },
    { key: `collection-sermons-${grace.id}`, value: { fields: { outline: { collapsed: true } } } },
  ]
  for (const preference of preferences) {
    await create('payload-preferences', {
      ...preference,
      user: { relationTo: 'users', value: admin.id },
    })
  }
  leftOut['payload-preferences'] = preferences.filter((p) => !isSimplePreference(p)).length

  await create('activity', {
    action: 'updated',
    audience: 'editors',
    who: 'Ann Admin (admin@example.com)',
    user: admin.id,
    itemType: 'sermons',
    docId: String(grace.id),
    title: 'Grace',
    summary: 'Ann Admin updated “Grace” (Sermon)',
    changedFields: ['title', 'outline'],
  })
  await create('activity', {
    action: 'deleted',
    audience: 'editors',
    who: 'Ann Admin (admin@example.com)',
    user: admin.id,
    itemType: 'sermons',
    docId: String(doomed.id),
    title: 'Doomed',
  })

  await payload.db.createGlobal({
    slug: 'header',
    data: { navItems: [{ id: rowId(), link: reference('pages', about.id, 'About') }] },
  })
  await payload.db.createGlobal({
    slug: 'footer',
    data: {
      navItems: [
        { id: rowId(), link: { type: 'custom', url: 'https://example.org', label: 'Elsewhere' } },
      ],
    },
  })

  // What the copy leaves out by design
  await create('payload-locked-documents', {
    document: { relationTo: 'sermons', value: grace.id },
    user: { relationTo: 'users', value: admin.id },
  })
  await create('search', {
    title: 'First news',
    priority: 10,
    doc: { relationTo: 'posts', value: first.id },
  })

  await remove('sermons', doomed.id)
  await remove('speakers', gone.id)
  if (mongo) {
    // MongoDB keeps references to these after they go; PostgreSQL wouldn't let them be deleted
    const lost = await create('sermon-audio', { filename: 'lost.mp3', mimeType: 'audio/mpeg' })
    await create('voiceprints', { recording: lost.id, model: 'model', slicing: 'v1' })
    await remove('sermon-audio', lost.id)
    const oldForm = await create('forms', { title: 'Old form' })
    await create('form-submissions', { form: oldForm.id, submissionData: [] })
    await remove('forms', oldForm.id)
    leftOut.voiceprints = 1
    leftOut['form-submissions'] = 1
  }

  const counts: Record<string, number> = {}
  const versions: Record<string, number> = {}
  for (const collection of payload.config.collections) {
    const slug = collection.slug as CollectionSlug
    counts[slug] = (await payload.db.count({ collection: slug })).totalDocs
    if (collection.versions) {
      versions[slug] = (await payload.db.countVersions({ collection: slug })).totalDocs
    }
  }
  const guid = (id: Id, legacyId?: number) => `cbc-sermon-${legacyId ?? id}`
  // As they're stored
  const { docs: recordings } = await payload.db.find<SermonAudio>({
    collection: 'sermon-audio',
    limit: 0,
    pagination: false,
  })
  return {
    mongo,
    counts,
    versions,
    leftOut,
    guids: { Grace: guid(grace.id, 538), Faith: guid(faith.id), Hope: STORED_GUID },
    recordings: Object.fromEntries(
      recordings.map((doc) => [
        String(doc.filename),
        { id: String(doc.id), publicId: doc.publicId ?? null },
      ]),
    ),
  }
}
