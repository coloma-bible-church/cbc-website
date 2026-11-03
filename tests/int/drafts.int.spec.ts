// @vitest-environment node
import type { Payload, TypedUser } from 'payload'
import React from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Post } from '@/payload-types'
import { findSermonBySlug, getSermon, getSermonDraft } from '@/sermons/queries'
import { draftOptions, getPreviewUser } from '@/utilities/drafts'
import { startTestPayload } from '../helpers/testPayload'

// Stands in for the request Next.js is rendering: whether draft mode is on, and its headers
const request = vi.hoisted(() => ({ draftMode: false, headers: new Headers(), headersRead: 0 }))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: request.draftMode }),
  headers: async () => {
    request.headersRead++
    return request.headers
  },
}))
// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))
// Rich text loads the admin UI's stylesheets, which Node can't import. No test renders it.
vi.mock('@/components/RichText', () => ({ default: () => null }))

let payload: Payload
let stop: () => Promise<void>
let editor: TypedUser
let token: string
// Outside Next.js there are no pages to refresh
const context = { disableRevalidate: true }
// Each collection has a published document with a newer draft ("<collection>-live") and one that
// was never published ("<collection>-unpublished"); these are their ids, by slug
const ids: Record<string, number> = {}

const content = (text: string): Post['content'] => ({
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [{ type: 'text', text, version: 1 }],
        version: 1,
      },
    ],
    direction: 'ltr',
    format: '',
    indent: 0,
    version: 1,
  },
})

// The fields each collection needs before it can be published
const required = {
  pages: {
    hero: { type: 'lowImpact' },
    layout: [{ blockType: 'archive', populateBy: 'collection', relationTo: 'posts' }],
  },
  posts: { content: content('Text') },
  sermons: { date: '2026-01-04T16:00:00.000Z' },
} as const

type Collection = keyof typeof required

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('drafts'))

  const credentials = { email: 'editor@example.com', password: 'preview-test-password' }
  editor = await payload.create({
    collection: 'users',
    data: { ...credentials, name: 'Ed Editor', roles: ['editor'] },
  })
  token = (await payload.login({ collection: 'users', data: credentials })).token!

  for (const collection of Object.keys(required) as Collection[]) {
    const create = async (key: 'live' | 'unpublished', data: object, draft = false) => {
      const slug = `${collection}-${key}`
      const doc = await payload.create({
        collection,
        // Payload can't type the data of whichever collection this is. generateSlug: false keeps
        // the slug when the title changes.
        data: { ...required[collection], ...data, slug, generateSlug: false } as never,
        draft,
        context,
      })
      ids[slug] = doc.id as number
    }
    await create('live', { title: 'Published', _status: 'published' })
    // An edit saved as a draft leaves the published version as it was
    await payload.update({
      collection,
      id: ids[`${collection}-live`],
      data: { title: 'Edited draft' },
      draft: true,
      context,
    })
    await create('unpublished', { title: 'Never published', _status: 'draft' }, true)
  }
})

afterAll(async () => {
  await stop?.()
})

beforeEach(() => {
  request.draftMode = false
  request.headers = new Headers()
  request.headersRead = 0
})

const signedIn = () => new Headers({ Authorization: `JWT ${token}` })

// What the page and post routes look up
const queryBySlug = async (collection: 'pages' | 'posts', slug: string) => {
  const user = await getPreviewUser(payload)
  const result = await payload.find({
    collection,
    ...draftOptions(user),
    limit: 1,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return result.docs[0]?.title ?? null
}

// What the sermon route looks up
const querySermonBySlug = async (slug: string) => {
  const user = await getPreviewUser(payload)
  const sermon = await (user ? getSermonDraft(slug, user) : getSermon(slug))
  return sermon?.title ?? null
}

const titles = async (key: 'live' | 'unpublished') => ({
  pages: await queryBySlug('pages', `pages-${key}`),
  posts: await queryBySlug('posts', `posts-${key}`),
  sermons: await querySermonBySlug(`sermons-${key}`),
})

describe('getPreviewUser', () => {
  it("is nobody outside draft mode, and doesn't read the request, which would make pages dynamic", async () => {
    request.headers = signedIn()
    expect(await getPreviewUser(payload)).toBeNull()
    expect(request.headersRead).toBe(0)
  })

  it('is the signed-in user in draft mode', async () => {
    request.draftMode = true
    request.headers = signedIn()
    expect(await getPreviewUser(payload)).toMatchObject({ id: editor.id, email: editor.email })
  })

  it('is nobody in draft mode without a valid session', async () => {
    request.draftMode = true
    expect(await getPreviewUser(payload)).toBeNull()

    const tampered = `${token.slice(0, -4)}AAAA`
    const forged: HeadersInit[] = [
      { Authorization: `JWT ${tampered}` },
      { Authorization: 'JWT not-a-token' },
      { Cookie: `payload-token=${tampered}` },
    ]
    for (const headers of forged) {
      request.headers = new Headers(headers)
      expect(await getPreviewUser(payload)).toBeNull()
    }
  })
})

describe('draft pages, posts and sermons', () => {
  it('are hidden from visitors', async () => {
    expect(await titles('live')).toEqual({
      pages: 'Published',
      posts: 'Published',
      sermons: 'Published',
    })
    expect(await titles('unpublished')).toEqual({ pages: null, posts: null, sermons: null })
  })

  it('stay hidden when draft mode is on without a signed-in user, as with a leaked build', async () => {
    request.draftMode = true
    request.headers = new Headers({ Authorization: 'JWT not-a-token' })
    expect(await titles('live')).toEqual({
      pages: 'Published',
      posts: 'Published',
      sermons: 'Published',
    })
    expect(await titles('unpublished')).toEqual({ pages: null, posts: null, sermons: null })
  })

  it('are shown to a signed-in user previewing', async () => {
    request.draftMode = true
    request.headers = signedIn()
    expect(await titles('live')).toEqual({
      pages: 'Edited draft',
      posts: 'Edited draft',
      sermons: 'Edited draft',
    })
    expect(await titles('unpublished')).toEqual({
      pages: 'Never published',
      posts: 'Never published',
      sermons: 'Never published',
    })
  })

  it('need draft mode as well as a session', async () => {
    request.headers = signedIn()
    expect(await titles('live')).toEqual({
      pages: 'Published',
      posts: 'Published',
      sermons: 'Published',
    })
  })

  it('are read for a sermon only with a user', async () => {
    expect(await findSermonBySlug(payload, 'sermons-unpublished')).toBeNull()
    expect(await findSermonBySlug(payload, 'sermons-unpublished', { user: null })).toBeNull()
    expect(await findSermonBySlug(payload, 'sermons-unpublished', { user: editor })).toMatchObject({
      title: 'Never published',
    })
    expect(await findSermonBySlug(payload, 'sermons-live')).toMatchObject({ title: 'Published' })
    expect(await getSermonDraft('sermons-live', editor)).toMatchObject({ title: 'Edited draft' })
  })
})

describe('content every visitor sees', () => {
  it('lists only published posts in an archive block', async () => {
    const { ArchiveBlock } = await import('@/blocks/ArchiveBlock/Component')
    const { CollectionArchive } = await import('@/components/CollectionArchive')
    const block = (await ArchiveBlock({
      blockType: 'archive',
      populateBy: 'collection',
      relationTo: 'posts',
      limit: 10,
    })) as React.ReactElement<{ children: React.ReactNode }>
    const archive = React.Children.toArray(block.props.children).find(
      (child): child is React.ReactElement<{ posts: Post[] }> =>
        React.isValidElement(child) && child.type === CollectionArchive,
    )
    expect(archive?.props.posts.map((post) => post.title)).toEqual(['Published'])
  })

  it("fills in the header's links only with published pages", async () => {
    const link = (label: string, id: number) => ({
      link: {
        type: 'reference' as const,
        label,
        reference: { relationTo: 'pages' as const, value: id },
      },
    })
    await payload.updateGlobal({
      slug: 'header',
      data: {
        navItems: [link('Live', ids['pages-live']), link('Unpublished', ids['pages-unpublished'])],
      },
      context,
    })
    const { getCachedGlobal } = await import('@/utilities/getGlobals')
    const header = await getCachedGlobal('header', 1)()
    const [live, unpublished] = (header.navItems ?? []).map(({ link }) => link.reference?.value)
    expect(live).toMatchObject({ slug: 'pages-live', title: 'Published' })
    // Left as an id, which CMSLink doesn't render
    expect(unpublished).toBe(ids['pages-unpublished'])
  })

  it('finds only published documents for redirects', async () => {
    const { getCachedDocument } = await import('@/utilities/getDocument')
    expect(await getCachedDocument('pages', 'pages-live')()).toMatchObject({ title: 'Published' })
    expect(await getCachedDocument('pages', 'pages-unpublished')()).toBeUndefined()
    expect(await getCachedDocument('posts', 'posts-unpublished')()).toBeUndefined()
  })
})
