// @vitest-environment node
import { createElement, type ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Breadcrumbs } from '@/components/Breadcrumbs'
import { InnerPage } from '@/components/InnerPage'
import { NotFoundContent } from '@/components/NotFound'
import { decodeSlug } from '@/utilities/decodeSlug'
import { breadcrumbTrail, innerPageColumn } from '../helpers/innerPage'

// A page in Pages, as the site reads it: any slug asked for is recorded, and none has a page.
// Nobody is previewing a draft.
const pages = vi.hoisted(() => ({ asked: [] as string[] }))
vi.mock('@/collections/Pages/queries', () => {
  const find = async (...args: unknown[]) => {
    pages.asked.push(args.find((arg) => typeof arg === 'string') as string)
    return null
  }
  return { findPage: find, getPage: find, getPublishedPages: async () => [] }
})
vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  getPayload: async () => ({}),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: false }),
  headers: async () => new Headers(),
}))
// Rich text loads the admin UI's stylesheets, which Node can't import
vi.mock('@/components/RichText', () => ({ default: () => null }))
// The search box under "Page not found" moves to the results with the router
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {} }),
}))

/** Some HTML, once its async components have finished, without React's text markers */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '')
}

/** What a page threw: Next.js' code for "not found", or the error itself */
async function thrown(page: Promise<unknown>) {
  const error = await page.then(
    () => {
      throw new Error('The page rendered')
    },
    (error: Error & { digest?: string }) => error,
  )
  return error.digest ?? error
}

describe('a slug from an address', () => {
  it('is decoded, for slugs with characters an address escapes', () => {
    expect(decodeSlug('love-one-another')).toBe('love-one-another')
    expect(decodeSlug('caf%C3%A9')).toBe('café')
  })

  // Next.js decodes /sermons/%25 to "%", which decoding again used to throw (a URIError in the log)
  it('is nothing when it can’t be decoded', () => {
    expect(decodeSlug('%')).toBeNull()
    expect(decodeSlug('100%-sure')).toBeNull()
    expect(decodeSlug('%E0%A4%A')).toBeNull()
  })
})

describe('the breadcrumb trail', () => {
  it('is one list of links back up, the slashes between them unread', async () => {
    const items = [
      { href: '/sermons', label: 'Sermons' },
      { href: '/sermons/series', label: 'Series' },
    ]
    const markup = await html(createElement(Breadcrumbs, { items }))
    expect(breadcrumbTrail(markup)).toEqual([
      ['/sermons', 'Sermons'],
      ['/sermons/series', 'Series'],
    ])
    // Read as the screen shows it
    expect(markup.replace(/<[^>]+>/g, '')).toBe('Sermons / Series')
  })
})

describe('an inner page', () => {
  it('lines up its heading and its body in one column, narrow or wide', async () => {
    for (const width of ['narrow', 'wide'] as const) {
      const markup = await html(createElement(InnerPage, { title: 'Bulletins', width }, 'Body'))
      expect(innerPageColumn(markup)).toBe(width)
      expect(markup).toMatch(/<h1[^>]*>Bulletins<\/h1>/)
    }
  })

  it('puts the trail, then what the page is, above its title', async () => {
    const markup = await html(
      createElement(InnerPage, {
        breadcrumbs: [
          { href: '/sermons', label: 'Sermons' },
          { href: '/sermons/series', label: 'Series' },
        ],
        label: 'Sermon series',
        title: 'Songs of Ascents',
        width: 'wide',
      }),
    )
    expect(breadcrumbTrail(markup)).toEqual([
      ['/sermons', 'Sermons'],
      ['/sermons/series', 'Series'],
    ])
    expect(markup).toMatch(
      /<\/nav><p class="uppercase">Sermon series<\/p><\/div><h1[^>]*>Songs of Ascents<\/h1>/,
    )
  })

  it('has nothing above or under its title that it isn’t given', async () => {
    const markup = await html(createElement(InnerPage, { title: 'Search', width: 'wide' }))
    expect(markup).not.toContain('Breadcrumb')
    // Hero's eyebrow and the room under the heading
    expect(markup).not.toContain('mb-4 text-sm')
    expect(markup).not.toContain('mt-6 grid')
  })

  it('lays out “Page not found” too, without a trail', async () => {
    const markup = await html(createElement(NotFoundContent))
    expect(innerPageColumn(markup)).toBe('narrow')
    expect(markup).toMatch(/<h1[^>]*>Page not found<\/h1>/)
    expect(markup).not.toContain('Breadcrumb')
  })
})

describe('a page in Pages', () => {
  beforeEach(() => {
    pages.asked = []
  })

  const args = (slug: string) => ({ params: Promise.resolve({ slug }) })

  it('is looked for by its decoded slug', async () => {
    const page = await import('@/app/(frontend)/[slug]/page')
    expect(await page.generateMetadata(args('caf%C3%A9'))).toEqual({})
    expect(pages.asked).toEqual(['café'])
  })

  it('is not found, without an error, at an address that can’t be decoded', async () => {
    const page = await import('@/app/(frontend)/[slug]/page')
    expect(await thrown(page.default(args('%')))).toBe('NEXT_HTTP_ERROR_FALLBACK;404')
    expect(await page.generateMetadata(args('%'))).toEqual({})
    expect(pages.asked).toEqual([])
  })
})
