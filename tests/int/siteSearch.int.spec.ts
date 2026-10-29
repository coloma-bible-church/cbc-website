// @vitest-environment node
import type { Payload } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  nameMatches,
  SEARCH_NAME_LIMIT,
  SEARCH_SERMON_LIMIT,
  searchSermons,
} from '@/app/(frontend)/search/searchSermons'
import type { Post, Sermon } from '@/payload-types'
import { kebab, sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Stands in for Next.js' data cache, which isn't running here: one entry per function and
// arguments, so the tests can see what gets cached. Like Next.js, it won't cache a cached function
// called inside another; here that fails.
const dataCache = vi.hoisted(() => ({
  entries: new Map<string, { name: string; value: string }>(),
}))
vi.mock('next/cache', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  const running = new AsyncLocalStorage<string>()
  return {
    unstable_cache: (fn: (...args: unknown[]) => Promise<unknown>, keyParts: string[]) => {
      const name = keyParts.join(',')
      return async (...args: unknown[]) => {
        const outer = running.getStore()
        if (outer) throw new Error(`${name} is called inside ${outer}, which Next.js won't cache`)
        const key = `${name}:${JSON.stringify(args)}`
        if (!dataCache.entries.has(key)) {
          const value = await running.run(name, () => fn(...args))
          dataCache.entries.set(key, { name, value: JSON.stringify(value) })
        }
        return JSON.parse(dataCache.entries.get(key)!.value)
      }
    },
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn(),
  }
})
// The post cards ask for the router, which only Next.js provides
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ prefetch: () => {}, push: () => {} }),
}))

const cachedNames = () => [...dataCache.entries.values()].map(({ name }) => name)

describe('nameMatches', () => {
  it('matches the start of each word, in any order', () => {
    expect(nameMatches('John Smith', ['smi'])).toBe(true)
    expect(nameMatches('John Smith', ['smith', 'john'])).toBe(true)
    expect(nameMatches('John Smith', ['ith'])).toBe(false)
    expect(nameMatches('John Smith', ['john', 'smyth'])).toBe(false)
  })

  it('ignores accents, apostrophes and hyphens in names', () => {
    expect(nameMatches('José Álvarez', ['jose', 'alv'])).toBe(true)
    expect(nameMatches('Pat O’Brien', ['obrien'])).toBe(true)
    expect(nameMatches('Mary-Jane Doe', ['jane'])).toBe(true)
  })
})

describe('the site search', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const slugs: Record<string, string> = {}
  // Outside Next.js there are no pages to refresh
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('site-search'))

    const speaker = async (key: string, name: string) => {
      const doc = await payload.create({
        collection: 'speakers',
        data: { name, slug: kebab(name) },
        context,
      })
      slugs[key] = doc.slug
      return doc.id
    }
    const series = async (key: string, title: string) => {
      const doc = await payload.create({
        collection: 'series',
        data: { title, slug: kebab(title) },
        context,
      })
      slugs[key] = doc.slug
      return doc.id
    }
    const jose = await speaker('jose', 'José Álvarez')
    const pat = await speaker('pat', 'Pat O’Brien')
    const beth = await speaker('beth', 'Beth Brown')
    const carl = await speaker('carl', 'Carl Draft')
    const john = await series('john', 'The Gospel of John')
    const grace = await series('grace', 'Amazing Grace')
    const hidden = await series('hidden', 'Coming Soon')

    const sermon = (
      data: Pick<Sermon, 'title' | 'date' | 'passages'> & { speaker: number; series?: number },
      draft = false,
    ) =>
      payload.create({
        collection: 'sermons',
        data: {
          ...data,
          service: 'morning',
          slug: sermonSlug(data.date, data.title),
          _status: draft ? 'draft' : 'published',
        },
        draft,
        context,
      })

    await sermon({
      title: 'Born Again',
      date: '2024-03-10T15:00:00.000Z',
      speaker: jose,
      series: john,
      passages: [{ book: 'John', startChapter: 3, startVerse: 1, endVerse: 21 }],
    })
    await sermon({
      title: 'God So Loved the World',
      date: '2025-01-05T16:00:00.000Z',
      speaker: beth,
      passages: [{ book: 'John', startChapter: 3, startVerse: 16, endVerse: 18 }],
    })
    await sermon({
      title: 'Living Water',
      date: '2025-02-02T16:00:00.000Z',
      speaker: jose,
      series: john,
      passages: [{ book: 'John', startChapter: 4, startVerse: 1, endVerse: 26 }],
    })
    // One more than the search shows, so it links to the rest
    for (let part = 1; part <= SEARCH_SERMON_LIMIT + 1; part++) {
      await sermon({
        title: `Part ${part}`,
        date: `2023-0${part}-05T16:00:00.000Z`,
        speaker: pat,
        series: grace,
        passages: [{ book: 'Eph', startChapter: 2 }],
      })
    }
    await sermon(
      {
        title: 'Secret Draft',
        date: '2025-03-02T16:00:00.000Z',
        speaker: carl,
        series: hidden,
        passages: [{ book: 'John', startChapter: 3, startVerse: 16 }],
      },
      true,
    )

    const content = (text: string): Post['content'] => ({
      root: {
        type: 'root',
        children: [
          { type: 'paragraph', children: [{ type: 'text', text, version: 1 }], version: 1 },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      },
    })
    // Published posts are copied into the search index
    for (const title of ['Grace for Today', 'Church Picnic']) {
      await payload.create({
        collection: 'posts',
        data: { title, slug: kebab(title), content: content(title), _status: 'published' },
        context,
      })
    }
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    dataCache.entries.clear()
  })

  const titles = (found: Awaited<ReturnType<typeof searchSermons>>) =>
    found?.sermons.docs.map((doc) => doc.title)
  const names = (found: Awaited<ReturnType<typeof searchSermons>>) => ({
    speakers: found?.speakers.map((speaker) => speaker.name),
    series: found?.series.map((series) => series.title),
  })

  describe('of sermons', () => {
    it('finds the newest matching sermons, and how many there are', async () => {
      const found = await searchSermons(payload, 'grace')
      expect(found?.sermons.totalDocs).toBe(SEARCH_SERMON_LIMIT + 1)
      expect(titles(found)).toEqual(['Part 6', 'Part 5', 'Part 4', 'Part 3', 'Part 2'])
      expect(names(found)).toEqual({ speakers: [], series: ['Amazing Grace'] })
    })

    it('finds sermons on a passage, verse by verse, without looking up names', async () => {
      const found = await searchSermons(payload, 'John 3:16')
      expect(titles(found)).toEqual(['God So Loved the World', 'Born Again'])
      expect(names(found)).toEqual({ speakers: [], series: [] })
      expect(cachedNames()).toEqual([])
    })

    it('finds speakers and series by word starts, ignoring case and accents', async () => {
      for (const q of ['jose', 'ÁLVAREZ', 'Jose Alv', 'josé álvarez']) {
        expect(names(await searchSermons(payload, q)).speakers).toEqual(['José Álvarez'])
      }
      for (const q of ['obrien', "O'Brien", 'o’brien']) {
        expect(names(await searchSermons(payload, q)).speakers).toEqual(['Pat O’Brien'])
      }
      expect(names(await searchSermons(payload, 'gospel JOHN'))).toEqual({
        speakers: [],
        series: ['The Gospel of John'],
      })
      expect(names(await searchSermons(payload, 'ose')).speakers).toEqual([])
    })

    it('leaves out drafts, and speakers and series that have only drafts', async () => {
      // The draft is by Carl Draft, in the series Coming Soon
      for (const q of ['secret', 'carl', 'coming soon']) {
        expect(await searchSermons(payload, q)).toBeNull()
      }
    })

    it('looks for nothing without words or a passage', async () => {
      const find = vi.spyOn(payload, 'find')
      try {
        expect(await searchSermons(payload, '?!')).toBeNull()
        expect(find).not.toHaveBeenCalled()
      } finally {
        find.mockRestore()
      }
    })

    it("isn't cached, and matches names from the cached filter choices", async () => {
      await searchSermons(payload, 'grace')
      const find = vi.spyOn(payload, 'find')
      try {
        await searchSermons(payload, 'water')
        const [sermons, ...populated] = find.mock.calls.map(([args]) => args)
        expect(sermons).toMatchObject({ collection: 'sermons', limit: SEARCH_SERMON_LIMIT })
        // Speakers and series are read only by id, for the names of the sermons listed
        for (const { collection, where } of populated) {
          expect(['speakers', 'series']).toContain(collection)
          expect(where).toEqual({ id: { in: expect.any(Array) } })
        }
      } finally {
        find.mockRestore()
      }
      expect(cachedNames()).toEqual(['sermon-facets'])
    })
  })

  describe('page', () => {
    // The search page as a visitor sees it
    const searchPage = async (q?: string | string[]) => {
      const { default: SearchPage } = await import('@/app/(frontend)/search/page')
      return renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q }) }))
    }
    const headings = (html: string) =>
      [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(([, text]) => text)
    const links = (html: string) =>
      [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => ({
        href: href.replace(/&amp;/g, '&'),
        text,
      }))

    it('shows sermons, speakers and series before posts, each in a section', async () => {
      const html = await searchPage('grace')
      expect(headings(html)).toEqual(['Sermons', 'Series', 'Posts'])
      expect(links(html)).toEqual(
        expect.arrayContaining([
          { href: '/sermons?q=grace', text: `See all ${SEARCH_SERMON_LIMIT + 1} sermons` },
          { href: `/sermons/series/${slugs.grace}`, text: 'Amazing Grace' },
        ]),
      )
      expect(html).toContain('Grace for Today')
      expect(html).not.toContain('Church Picnic')
      expect(html).not.toContain('No results found.')
    })

    it('links to the speakers it finds, and to sermons on a passage', async () => {
      const speakers = await searchPage('álvarez')
      expect(headings(speakers)).toEqual(['Sermons', 'Speakers'])
      expect(links(speakers)).toContainEqual({
        href: `/sermons/speakers/${slugs.jose}`,
        text: 'José Álvarez',
      })

      const passage = await searchPage('John 3:16')
      expect(headings(passage)).toEqual(['Sermons'])
      expect(passage).toContain('God So Loved the World')
      // Every match is shown, so there's no link to more
      expect(passage).not.toContain('See all')
    })

    it('lists the latest posts for an empty search, as before, without sermons', async () => {
      const find = vi.spyOn(payload, 'find')
      try {
        for (const q of [undefined, '', '   ']) {
          const html = await searchPage(q)
          expect(headings(html)).toEqual([])
          expect(html).toContain('Grace for Today')
          expect(html).toContain('Church Picnic')
        }
        expect(new Set(find.mock.calls.map(([args]) => args.collection))).toEqual(
          new Set(['search']),
        )
      } finally {
        find.mockRestore()
      }
      expect(cachedNames()).toEqual([])
    })

    it('says when nothing is found', async () => {
      const html = await searchPage('zzzz')
      expect(headings(html)).toEqual([])
      expect(html).toContain('No results found.')
    })

    it('shows what was searched for in the box', async () => {
      expect(await searchPage('  living   water ')).toMatch(/<input[^>]*value="living water"/)
    })

    it('searches sermons for the same shortened words as posts', async () => {
      const searched = async (q: string) => {
        const find = vi.spyOn(payload, 'find')
        try {
          await searchPage(q)
          const where = (collection: string) =>
            JSON.stringify(find.mock.calls.find(([args]) => args.collection === collection)?.[0])
          return { posts: where('search'), sermons: where('sermons') }
        } finally {
          find.mockRestore()
        }
      }
      const eight = 'one two three four five six seven eight'
      const long = await searched(`${eight} nine ten`)
      expect(long.posts).toContain(`"like":"${eight}"`)
      expect(long.sermons).toContain(`"searchText":{"like":"${eight}"}`)
      expect(long.sermons).not.toContain('nine')

      const longWord = await searched('x'.repeat(500))
      expect(longWord.posts).toContain(`"like":"${'x'.repeat(100)}"`)
      expect(longWord.sermons).toContain(`"like":"${'x'.repeat(100)}"`)
      expect(longWord.sermons).not.toContain('x'.repeat(101))
    })
  })

  describe('with many speakers of the same name', () => {
    beforeAll(async () => {
      for (let n = 1; n <= SEARCH_NAME_LIMIT + 1; n++) {
        const speaker = await payload.create({
          collection: 'speakers',
          data: { name: `Guest Speaker ${n}`, slug: `guest-speaker-${n}` },
          context,
        })
        await payload.create({
          collection: 'sermons',
          data: {
            title: `Visit ${n}`,
            slug: `visit-${n}`,
            date: new Date(Date.UTC(2022, 0, 2 + 7 * n, 16)).toISOString(),
            service: 'morning',
            speaker: speaker.id,
            passages: [{ book: 'Ps', startChapter: n }],
            _status: 'published',
          },
          context,
        })
      }
    })

    it('lists only the first few', async () => {
      const found = await searchSermons(payload, 'guest')
      expect(found?.speakers).toHaveLength(SEARCH_NAME_LIMIT)
      expect(found?.sermons.docs).toHaveLength(SEARCH_SERMON_LIMIT)
    })
  })
})
