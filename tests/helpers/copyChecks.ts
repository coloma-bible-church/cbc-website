import type { CollectionSlug, Payload, Where } from 'payload'
import { expect, it } from 'vitest'

import type { Sermon } from '@/payload-types'
import { episodeGuid, findPodcastEpisodes } from '@/sermons/podcast'
import { sermonAudioPath } from '@/sermons/urls'
import { COPY_PASSWORD, STORED_GUID, type CopyFacts } from './copySeed'

// Payload's own collections that the copy leaves out
const NOT_COPIED = ['payload-locked-documents', 'payload-kv', 'payload-migrations', 'search']

type Doc = Record<string, unknown> & { id: number }
type Node = { type?: string; fields?: Record<string, unknown>; children?: Node[] }

/** Every node of some rich text (PostgreSQL keeps JSON with its keys in an order of its own) */
const nodes = (state: unknown): Node[] => {
  const out: Node[] = []
  const walk = (node: Node) => {
    out.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  const root = (state as { root?: Node } | null)?.root
  if (root) walk(root)
  return out
}

/**
 * The checks on a site copied from the one tests/helpers/copySeed.ts makes, through Payload on
 * the PostgreSQL copy. Registers its tests in the calling describe block.
 */
export function checksOfCopiedSite(context: () => { payload: Payload; facts: CopyFacts }) {
  const one = async (collection: string, where: Where, depth = 0) => {
    const { payload } = context()
    const { docs } = await payload.find({
      collection: collection as CollectionSlug,
      where,
      depth,
      limit: 2,
      draft: false,
      overrideAccess: true,
    })
    expect(docs, `one ${collection} where ${JSON.stringify(where)}`).toHaveLength(1)
    return docs[0] as unknown as Doc
  }
  const byTitle = (collection: string, title: string, depth = 0) =>
    one(collection, { title: { equals: title } }, depth)
  // Each makes a few dozen queries, while the other test files run beside it
  const check = (name: string, fn: () => Promise<void>) => it(name, fn, 60_000)

  check(
    'has every document, less those left out because what they needed was deleted',
    async () => {
      const { payload, facts } = context()
      for (const [slug, n] of Object.entries(facts.counts)) {
        if (NOT_COPIED.includes(slug)) continue
        const { totalDocs } = await payload.db.count({ collection: slug as CollectionSlug })
        expect({ slug, totalDocs }).toEqual({ slug, totalDocs: n - (facts.leftOut[slug] ?? 0) })
      }
      for (const [slug, n] of Object.entries(facts.versions)) {
        const { totalDocs } = await payload.db.countVersions({ collection: slug as CollectionSlug })
        expect({ slug, versions: totalDocs }).toEqual({ slug, versions: n })
      }
      expect((await payload.db.count({ collection: 'payload-locked-documents' })).totalDocs).toBe(0)
      expect((await payload.findGlobal({ slug: 'footer' })).navItems).toHaveLength(1)
    },
  )

  check('keeps every reference, now by the new ids', async () => {
    const { payload } = context()
    const media = await one('media', { alt: { equals: 'Pastor' } })
    const john = await one('speakers', { name: { equals: 'John Smith' } })
    const romans = await byTitle('series', 'Romans')
    const recording = await one('sermon-audio', { filename: { equals: '2024-03-10.mp3' } })
    const twin = await one('sermon-audio', { filename: { equals: '2024-03-10-copy.mp3' } })
    const admin = await one('users', { email: { equals: 'admin@example.com' } })
    const news = await byTitle('categories', 'News')
    const contact = await byTitle('forms', 'Contact')
    const first = await byTitle('posts', 'First news')
    const second = await byTitle('posts', 'Second news')
    const about = await byTitle('pages', 'About')

    // Read through Payload, which only finds what's there
    const grace = (await byTitle('sermons', 'Grace', 1)) as unknown as Sermon
    expect(grace.speaker).toMatchObject({ id: john.id, name: 'John Smith' })
    expect(grace.series).toMatchObject({ id: romans.id, title: 'Romans' })
    expect(grace.audio).toMatchObject({
      id: recording.id,
      filename: '2024-03-10.mp3',
      duration: 1800,
    })
    expect(grace).toMatchObject({ legacyId: 538, passageLabel: 'John 3:16', bookKeys: [43] })
    expect(grace.passages).toEqual([
      expect.objectContaining({ book: 'John', startChapter: 3, startVerse: 16 }),
    ])
    expect(john.photo).toBe(media.id)
    expect(romans.image).toBe(media.id)

    // A speaker deleted while a sermon still named it
    expect((await byTitle('sermons', 'Faith')).speaker).toBeNull()

    // Without these, the address of a recording a browser uploaded would be wrong
    expect(recording).toMatchObject({
      prefix: 'uploads',
      _objectKey: '0b7e7c1a-4d2f-4a8e-9c3b-5f6a7d8e9f01',
    })
    expect(twin.possibleDuplicateOf).toBe(recording.id)
    expect(twin.speakerConfirmed).toMatchObject({ speaker: john.id, by: admin.id })
    expect(await one('voiceprints', {})).toMatchObject({ recording: recording.id, model: 'model' })

    expect(first).toMatchObject({
      relatedPosts: [second.id],
      categories: [news.id],
      authors: [admin.id],
      heroImage: media.id,
    })
    expect(second.relatedPosts).toEqual([first.id])

    expect(about.hero).toMatchObject({
      media: media.id,
      links: [
        { link: expect.objectContaining({ reference: { relationTo: 'posts', value: first.id } }) },
      ],
    })
    expect(about.layout).toEqual([
      expect.objectContaining({ blockType: 'mediaBlock', media: media.id }),
      expect.objectContaining({
        blockType: 'content',
        columns: [
          expect.objectContaining({
            link: expect.objectContaining({ reference: { relationTo: 'posts', value: second.id } }),
          }),
        ],
      }),
      expect.objectContaining({ blockType: 'archive', categories: [news.id] }),
      expect.objectContaining({ blockType: 'formBlock', form: contact.id }),
    ])
    expect(about.meta).toMatchObject({ title: 'About us', image: media.id })

    const year = await one('payload-folders', { name: { equals: '2024' } })
    const photos = await one('payload-folders', { name: { equals: 'Photos' } })
    expect(media.folder).toBe(year.id)
    expect(year.folder).toBe(photos.id)
    expect(media).toMatchObject({
      filename: 'pastor.jpg',
      filesize: 1000,
      sizes: { thumbnail: expect.objectContaining({ filename: 'pastor-300x300.jpg', width: 300 }) },
    })

    expect(await one('redirects', { from: { equals: '/old-about' } })).toMatchObject({
      to: { reference: { relationTo: 'pages', value: about.id } },
    })
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect(header.navItems?.[0]?.link.reference).toEqual({ relationTo: 'pages', value: about.id })

    expect(await one('old-site-records', { oldId: { equals: 538 } })).toMatchObject({
      sermon: grace.id,
      // Without the NUL characters, which PostgreSQL can't store
      data: { title: 'Grace', views: 12, tags: ['a', 'b'], album: 'Sermons' },
    })
    expect((await one('old-site-records', { oldId: { equals: 4512 } })).recording).toBe(
      recording.id,
    )
    expect((await one('groupme-posts', {})).postedBy).toBe(admin.id)
    expect(await one('form-submissions', { form: { equals: contact.id } })).toMatchObject({
      submissionData: [expect.objectContaining({ field: 'name', value: 'A visitor' })],
    })
  })

  check('remaps the links and embeds in rich text', async () => {
    const about = await byTitle('pages', 'About')
    const media = await one('media', { alt: { equals: 'Pastor' } })
    const first = nodes((await byTitle('posts', 'First news')).content)
    expect(first.find((n) => n.type === 'link')?.fields).toMatchObject({
      linkType: 'internal',
      doc: { relationTo: 'pages', value: about.id },
    })
    expect(first.find((n) => n.type === 'block')?.fields).toMatchObject({
      blockType: 'mediaBlock',
      media: media.id,
    })
    const grace = nodes((await byTitle('sermons', 'Grace')).outline)
    expect(grace.find((n) => n.type === 'link')?.fields).toMatchObject({
      doc: { relationTo: 'pages', value: about.id },
    })
  })

  check("keeps each document's versions, with their own references remapped", async () => {
    const { payload } = context()
    const grace = await byTitle('sermons', 'Grace')
    const john = await one('speakers', { name: { equals: 'John Smith' } })
    const { docs } = await payload.findVersions({
      collection: 'sermons',
      where: { parent: { equals: grace.id } },
      sort: 'createdAt',
      depth: 0,
    })
    expect(docs.map((v) => [v.version.title, v.latest])).toEqual([
      ['Grace (draft)', false],
      ['Grace', true],
    ])
    expect(docs[1].version).toMatchObject({ speaker: john.id, podcastGuid: 'cbc-sermon-538' })
  })

  check('lets everyone sign in with the password they had', async () => {
    const { payload } = context()
    const admin = await one('users', { email: { equals: 'admin@example.com' } })
    const result = await payload.login({
      collection: 'users',
      data: { email: 'admin@example.com', password: COPY_PASSWORD },
    })
    expect(result.token).toBeTruthy()
    expect(result.user?.id).toBe(admin.id)
    await expect(
      payload.login({
        collection: 'users',
        data: { email: 'admin@example.com', password: 'wrong' },
      }),
    ).rejects.toThrow()
    // Wrong passwords counted before the move still count (a field Payload only reads itself)
    const editor = await payload.db.findOne<Doc>({
      collection: 'users',
      where: { email: { equals: 'editor@example.com' } },
    })
    expect(editor?.loginAttempts).toBe(2)
  })

  check('gives podcast apps the same episode guids as before', async () => {
    const { payload, facts } = context()
    const { episodes } = await findPodcastEpisodes(payload)
    const guids = Object.fromEntries(episodes.map((e) => [e.title, episodeGuid(e)]))
    expect(guids).toEqual({ Grace: facts.guids.Grace, Faith: facts.guids.Faith })
    expect((await byTitle('sermons', 'Hope')).podcastGuid).toBe(STORED_GUID)
    expect((await byTitle('sermons', 'Faith')).podcastGuid).toBe(facts.guids.Faith)
  })

  check(
    'gives recordings the same addresses as before, and one without a public id a new one',
    async () => {
      const { payload, facts } = context()
      // One was saved before there were public ids, which the site gives one as it starts
      expect(facts.recordings['2024-03-10-copy.mp3']).toMatchObject({ publicId: null })
      const addresses: Record<string, string> = {}
      for (const [filename, before] of Object.entries(facts.recordings)) {
        const { publicId } = await one('sermon-audio', { filename: { equals: filename } })
        if (before.publicId)
          expect({ filename, publicId }).toEqual({ filename, publicId: before.publicId })
        else
          expect(publicId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          )
        addresses[filename] = `/sermons/audio/${publicId}.mp3`
      }
      // As the podcast feed gives them
      const { episodes } = await findPodcastEpisodes(payload)
      expect(
        Object.fromEntries(episodes.map((e) => [e.audio.filename, sermonAudioPath(e.audio)])),
      ).toEqual(addresses)
    },
  )

  check(
    'keeps scheduled publishing, preferences and the activity log, by the new ids',
    async () => {
      const { payload, facts } = context()
      const admin = await one('users', { email: { equals: 'admin@example.com' } })
      const hope = await byTitle('sermons', 'Hope')
      const grace = await byTitle('sermons', 'Grace')

      const job = await one('payload-jobs', {})
      expect(job).toMatchObject({
        taskSlug: 'schedulePublish',
        input: {
          type: 'publish',
          doc: { relationTo: 'sermons', value: String(hope.id) },
          user: { relationTo: 'users', value: admin.id },
        },
      })
      expect(job.completedAt ?? null).toBeNull()

      const { docs: preferences } = await payload.find({
        collection: 'payload-preferences',
        depth: 0,
      })
      expect(preferences).toHaveLength(2 - facts.leftOut['payload-preferences'])
      expect(preferences.find((p) => p.key === 'sermons-list')).toMatchObject({
        user: { relationTo: 'users', value: admin.id },
        value: { limit: 25 },
      })

      expect(
        await one('activity', { title: { equals: 'Grace' }, action: { equals: 'updated' } }),
      ).toMatchObject({
        docId: String(grace.id),
        user: admin.id,
        changedFields: ['title', 'outline'],
      })
      expect((await one('activity', { title: { equals: 'Doomed' } })).docId).toBeNull()
    },
  )

  check('makes the search results again from the published posts', async () => {
    const { payload } = context()
    const { docs } = await payload.find({ collection: 'search', depth: 0, sort: 'title' })
    const posts = await Promise.all(['First news', 'Second news'].map((t) => byTitle('posts', t)))
    expect(docs.map((d) => d.doc)).toEqual(posts.map((p) => ({ relationTo: 'posts', value: p.id })))
  })

  check('numbers new documents after the copied ones', async () => {
    const { payload } = context()
    const { docs } = await payload.find({ collection: 'speakers', sort: '-id', limit: 1, depth: 0 })
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'New Speaker', slug: 'new-speaker' },
      context: { disableRevalidate: true },
    })
    expect(speaker.id).toBeGreaterThan(docs[0].id)
    await payload.delete({
      collection: 'speakers',
      id: speaker.id,
      context: { disableRevalidate: true },
    })
  })
}
