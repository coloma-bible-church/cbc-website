// @vitest-environment node
import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { BUILT_IN_PAGE_SLUGS, isBuiltInPageSlug } from '@/utilities/builtInPages'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there are no pages to refresh
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('the site’s own pages', () => {
  it('are every route folder of the site, so none can be hidden by a page in Pages', () => {
    const routes = (group: string) =>
      readdirSync(path.resolve(process.cwd(), 'src/app', group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name))
        .map((entry) => entry.name)
    expect([...routes('(frontend)'), ...routes('(payload)')].sort()).toEqual(
      [...BUILT_IN_PAGE_SLUGS].sort(),
    )
  })

  it('are matched however the address is written', () => {
    expect(isBuiltInPageSlug('about')).toBe(true)
    expect(isBuiltInPageSlug(' Resources ')).toBe(true)
    expect(isBuiltInPageSlug('about-us')).toBe(false)
    expect(isBuiltInPageSlug('Contact')).toBe(true)
    expect(isBuiltInPageSlug('contact-us')).toBe(false)
    expect(isBuiltInPageSlug(null)).toBe(false)
  })
})

describe('a page in Pages', () => {
  let payload: Payload
  let stop: () => Promise<void>
  // Without a slug, Payload makes one from the title, which its types can't tell
  const page = (title: string, slug?: string) =>
    ({
      title,
      ...(slug ? { slug, generateSlug: false } : {}),
      hero: { type: 'lowImpact' },
      layout: [{ blockType: 'archive', populateBy: 'collection', relationTo: 'posts' }],
      _status: 'published',
    }) as never

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('built-in-pages'))
  })

  afterAll(async () => {
    await stop?.()
  })

  it('can’t be published at an address the site uses for its own page', async () => {
    for (const [title, slug] of [
      ['About', undefined],
      ['Resources', undefined],
      ['Our sermons', 'sermons'],
    ] as const) {
      const error = (await payload.create({ collection: 'pages', data: page(title, slug) }).then(
        () => null,
        (err: unknown) => err,
      )) as { data?: { errors?: { message: string; path: string }[] } } | null
      expect(error?.data?.errors, title).toEqual([
        expect.objectContaining({
          path: 'slug',
          message: expect.stringContaining('one of the site’s own pages'),
        }),
      ])
    }
  })

  it('can be published at any other address', async () => {
    const about = await payload.create({ collection: 'pages', data: page('About us') })
    expect(about.slug).toBe('about-us')
    const contact = await payload.create({ collection: 'pages', data: page('Visit us') })
    expect(contact.slug).toBe('visit-us')
  })
})
