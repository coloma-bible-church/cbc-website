// @vitest-environment node
import type { CollectionSlug, Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>
let admin: User

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('publicReadCaps'))
  admin = await payload.create({
    collection: 'users',
    data: { email: 'admin@example.test', name: 'Ada Admin', password: 'test-password-1' },
  })
  for (let i = 1; i <= 12; i++) {
    await payload.create({
      collection: 'categories',
      data: { title: `Category ${i}`, slug: `category-${i}` },
    })
  }
})

afterAll(async () => {
  await stop?.()
})

// An anonymous request to the REST API, as Payload's endpoints make it
const anonymousREST = () => ({ overrideAccess: false, req: { payloadAPI: 'REST' as const } })

describe('anonymous REST reads', () => {
  const collections: CollectionSlug[] = [
    'pages',
    'posts',
    'media',
    'categories',
    'search',
    'redirects',
    'forms',
    'bulletins',
    'hymns',
  ]

  it.each(collections)('are capped on %s', async (collection) => {
    const all = await payload.find({ collection, limit: 0, depth: 5, ...anonymousREST() })
    expect(all.limit).toBe(10)
    const many = await payload.find({ collection, limit: 1000, ...anonymousREST() })
    expect(many.limit).toBe(50)
  })

  it('return a page of documents at a time', async () => {
    const { docs, totalDocs } = await payload.find({
      collection: 'categories',
      limit: 0,
      ...anonymousREST(),
    })
    expect(docs).toHaveLength(10)
    expect(totalDocs).toBe(12)
  })

  it('aren’t capped for signed-in users or the site’s own reads', async () => {
    const signedIn = await payload.find({
      collection: 'categories',
      limit: 0,
      overrideAccess: false,
      user: admin,
      req: { payloadAPI: 'REST' },
    })
    expect(signedIn.docs).toHaveLength(12)
    const local = await payload.find({ collection: 'categories', limit: 0 })
    expect(local.docs).toHaveLength(12)
  })
})

describe('the search page', () => {
  // The words the page searched sermons for, from the query it gave Payload
  const searchedFor = async (q: string | string[]) => {
    const { default: SearchPage } = await import('@/app/(frontend)/search/page')
    const find = vi.spyOn(payload, 'find')
    await SearchPage({ searchParams: Promise.resolve({ q }) })
    const sermons = find.mock.calls.find(([args]) => args.collection === 'sermons')?.[0]
    find.mockRestore()
    return /"searchText":\{"like":"([^"]*)"\}/.exec(JSON.stringify(sermons?.where))?.[1]
  }

  it('shortens long searches and keeps at most 8 words', async () => {
    expect(await searchedFor('x'.repeat(500))).toBe('x'.repeat(100))
    expect(await searchedFor('  one   two\tthree four five six seven eight nine ten ')).toBe(
      'one two three four five six seven eight',
    )
  })

  it('uses the first of several q parameters', async () => {
    expect(await searchedFor(['grace', 'peace'])).toBe('grace')
  })
})
