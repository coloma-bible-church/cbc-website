// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PAGES_TAG, SERMONS_TAG, VOICES_TAG } from '@/utilities/cacheTags'
import { startTestPayload } from '../helpers/testPayload'

// What each save asks Next.js to expire and refresh. Outside Next.js, cached functions just run.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: nextCache.revalidateTag,
  revalidatePath: nextCache.revalidatePath,
}))

let payload: Payload
let stop: () => Promise<void>
let token: string

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('draftSaveCaches'))
  const credentials = { email: 'editor@example.test', password: 'draft-save-test-password' }
  await payload.create({
    collection: 'users',
    data: { ...credentials, name: 'Ed Editor', roles: ['pages', 'sermons'] },
  })
  token = (await payload.login({ collection: 'users', data: credentials })).token!
})

afterAll(async () => {
  await stop?.()
})

beforeEach(() => {
  nextCache.revalidateTag.mockClear()
  nextCache.revalidatePath.mockClear()
})

const expired = () => nextCache.revalidateTag.mock.calls.map(([tag]) => tag)
const refreshed = () => nextCache.revalidatePath.mock.calls.map(([path]) => path)
const nothingExpired = () => {
  expect(expired()).toEqual([])
  expect(refreshed()).toEqual([])
}
const clear = () => {
  nextCache.revalidateTag.mockClear()
  nextCache.revalidatePath.mockClear()
}

// Restoring a version as the admin does it: Payload's Local API can't restore as a draft
const restore = async (
  versionId: number | string,
  asDraft: boolean,
  collection: 'sermons' | 'pages' = 'sermons',
) => {
  const res = await handleEndpoints({
    config: payload.config,
    request: new Request(
      `http://localhost/api/${collection}/versions/${versionId}${asDraft ? '?draft=true' : ''}`,
      { method: 'POST', headers: { Authorization: `JWT ${token}` } },
    ),
  })
  expect(res.status).toBe(200)
}

// The latest draft version of a sermon or page: the pending draft
const pendingDraft = async (collection: 'sermons' | 'pages', id: number) =>
  (
    await payload.findVersions({
      collection,
      where: { and: [{ parent: { equals: id } }, { 'version._status': { equals: 'draft' } }] },
      sort: '-updatedAt',
      depth: 0,
      limit: 1,
    })
  ).docs[0].id

// What the site shows of a sermon or page: the document itself
const live = async (collection: 'sermons' | 'pages', id: number) => {
  const { _status, slug } = await payload.findByID({ collection, id, draft: false, depth: 0 })
  return { _status, slug }
}

// Payload passes a draft save the latest version as its previousDoc, which is the published one
// until the first draft after a publish: these saves would otherwise look like an unpublish
describe('what a save of a published sermon expires', () => {
  const slug = '2026-01-04-grace-abounds'
  let id: number

  beforeAll(async () => {
    ;({ id } = await payload.create({
      collection: 'sermons',
      data: {
        title: 'Grace Abounds',
        date: '2026-01-04T16:00:00.000Z',
        slug,
        generateSlug: false,
        _status: 'published',
      },
    }))
  })

  it('nothing for a draft, the first after the publish or another', async () => {
    for (const description of ['First draft', 'Second draft']) {
      await payload.update({ collection: 'sermons', id, data: { description }, draft: true })
      nothingExpired()
    }
  })

  // With the published version the latest one, a restore looks like an unpublish too
  it('nothing for restoring a version as a draft, but the sermons for one that takes it off the site', async () => {
    const versionWith = async (_status: 'draft' | 'published') =>
      (
        await payload.findVersions({
          collection: 'sermons',
          where: { and: [{ parent: { equals: id } }, { 'version._status': { equals: _status } }] },
          depth: 0,
          limit: 1,
        })
      ).docs[0].id
    const live = async () =>
      (await payload.findByID({ collection: 'sermons', id, draft: false, depth: 0 }))._status

    await payload.update({ collection: 'sermons', id, data: { _status: 'published' } })
    clear()
    await restore(await versionWith('published'), true)
    nothingExpired()
    expect(await live()).toBe('published')

    // Restoring a draft version, not as a draft, makes the sermon itself that draft
    await payload.update({ collection: 'sermons', id, data: { _status: 'published' } })
    clear()
    await restore(await versionWith('draft'), false)
    expect(await live()).toBe('draft')
    expect(expired()).toContain(SERMONS_TAG)
    expect(refreshed()).toContain(`/sermons/${slug}`)
  })

  it('the sermons and the voice references, and its page, for a publish', async () => {
    await payload.update({ collection: 'sermons', id, data: { _status: 'published' } })
    expect(expired()).toContain(SERMONS_TAG)
    expect(expired()).toContain(VOICES_TAG)
    expect(refreshed()).toContain(`/sermons/${slug}`)
  })

  it('the sermons and the voice references, and its page, for an unpublish', async () => {
    await payload.update({ collection: 'sermons', id, data: { _status: 'draft' } })
    expect(expired()).toContain(SERMONS_TAG)
    expect(expired()).toContain(VOICES_TAG)
    expect(refreshed()).toContain(`/sermons/${slug}`)
  })
})

describe('what a save of a published page expires', () => {
  let id: number

  beforeAll(async () => {
    ;({ id } = await payload.create({
      collection: 'pages',
      data: {
        title: 'Missions',
        slug: 'missions',
        generateSlug: false,
        layout: [{ blockType: 'pageHeading', size: 'short' }],
        _status: 'published',
      },
    }))
  })

  it('nothing for the autosaves while an editor types, the first after the publish or another', async () => {
    for (const title of ['Missions and', 'Missions and outreach']) {
      await payload.update({
        collection: 'pages',
        id,
        data: { title },
        draft: true,
        autosave: true,
      })
      nothingExpired()
    }
  })

  it('the pages, and its address, for a publish and an unpublish', async () => {
    for (const _status of ['published', 'draft'] as const) {
      clear()
      await payload.update({ collection: 'pages', id, data: { _status } })
      expect(expired()).toContain(PAGES_TAG)
      expect(refreshed()).toContain('/missions')
    }
  })
})

// With a draft pending, Payload passes that draft as the save's previousDoc: an unpublish or a
// restore then looked like a change to a sermon or page that was never on the site, at the
// draft's address, and expired nothing, so the old page stayed up
describe('what a save of a published sermon with a draft at another address pending expires', () => {
  let day = 10
  // Published at old, with a draft at new; each on a day of its own
  const pending = async () => {
    const date = `2026-02-${day++}T16:00:00.000Z`
    const old = `${date.slice(0, 10)}-before`
    const { id } = await payload.create({
      collection: 'sermons',
      data: { title: 'Before', date, slug: old, generateSlug: false, _status: 'published' },
    })
    const now = `${old}-after`
    await payload.update({ collection: 'sermons', id, data: { slug: now }, draft: true })
    clear()
    return { id, old: `/sermons/${old}`, now: `/sermons/${now}` }
  }

  it('the sermons and the voice references, and its old page, for an unpublish', async () => {
    const { id, old } = await pending()
    await payload.update({ collection: 'sermons', id, data: { _status: 'draft' } })
    expect(await live('sermons', id)).toEqual({
      _status: 'draft',
      slug: expect.stringMatching(/-after$/),
    })
    expect(expired()).toContain(SERMONS_TAG)
    expect(expired()).toContain(VOICES_TAG)
    expect(refreshed()).toContain(old)
  })

  it('the sermons, and its old page, for restoring a draft version, not as a draft', async () => {
    const { id, old } = await pending()
    await restore(await pendingDraft('sermons', id), false)
    expect((await live('sermons', id))._status).toBe('draft')
    expect(expired()).toContain(SERMONS_TAG)
    expect(refreshed()).toContain(old)
  })

  it('the sermons, and both its pages, for publishing the draft', async () => {
    const { id, old, now } = await pending()
    await payload.update({ collection: 'sermons', id, data: { _status: 'published' } })
    expect(expired()).toContain(SERMONS_TAG)
    expect(refreshed()).toEqual(expect.arrayContaining([old, now]))
  })

  it('nothing for another draft, or restoring a version as a draft', async () => {
    const { id } = await pending()
    await payload.update({ collection: 'sermons', id, data: { title: 'After' }, draft: true })
    await restore(await pendingDraft('sermons', id), true)
    nothingExpired()
  })
})

describe('what a save of a published page with a draft at another address pending expires', () => {
  let n = 0
  // Published at old, with a draft at new
  const pending = async () => {
    const old = `outreach-${++n}`
    const { id } = await payload.create({
      collection: 'pages',
      data: {
        title: 'Outreach',
        slug: old,
        generateSlug: false,
        layout: [{ blockType: 'pageHeading', size: 'short' }],
        _status: 'published',
      },
    })
    const now = `${old}-near-and-far`
    await payload.update({
      collection: 'pages',
      id,
      data: { slug: now },
      draft: true,
      autosave: true,
    })
    clear()
    return { id, old: `/${old}`, now: `/${now}` }
  }

  it('the pages, and its old address, for an unpublish', async () => {
    const { id, old, now } = await pending()
    await payload.update({ collection: 'pages', id, data: { _status: 'draft' } })
    expect(await live('pages', id)).toEqual({ _status: 'draft', slug: now.slice(1) })
    expect(expired()).toContain(PAGES_TAG)
    expect(refreshed()).toContain(old)
  })

  it('the pages, and its old address, for restoring a draft version, not as a draft', async () => {
    const { id, old } = await pending()
    await restore(await pendingDraft('pages', id), false, 'pages')
    expect((await live('pages', id))._status).toBe('draft')
    expect(expired()).toContain(PAGES_TAG)
    expect(refreshed()).toContain(old)
  })

  it('the pages, and both its addresses, for publishing the draft', async () => {
    const { id, old, now } = await pending()
    await payload.update({ collection: 'pages', id, data: { _status: 'published' } })
    expect(expired()).toContain(PAGES_TAG)
    expect(refreshed()).toEqual(expect.arrayContaining([old, now]))
  })

  it('nothing for another autosave, or restoring a version as a draft', async () => {
    const { id } = await pending()
    await payload.update({
      collection: 'pages',
      id,
      data: { title: 'Outreach near and far' },
      draft: true,
      autosave: true,
    })
    await restore(await pendingDraft('pages', id), true, 'pages')
    nothingExpired()
  })
})
