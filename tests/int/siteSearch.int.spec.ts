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
import type { Sermon } from '@/payload-types'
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
      const name = keyParts.slice(1).join(',') /* after the build's id (src/utilities/cache.ts) */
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

// The search box asks for the router, which only Next.js provides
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

describe('the site search’s sermons', () => {
  // Was: 5, which left a gap at the end of the second column
  it('fill both columns of the sermon list on a desktop', () => {
    expect(SEARCH_SERMON_LIMIT % 2).toBe(0)
    // No fewer than before
    expect(SEARCH_SERMON_LIMIT).toBeGreaterThanOrEqual(5)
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
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    dataCache.entries.clear()
  })

  const titles = (found: Awaited<ReturnType<typeof searchSermons>>) =>
    found?.sermons.docs.map((doc) => doc.title)
  // The newest parts, as many as the search shows: "Part 7" to "Part 2"
  const newestParts = Array.from(
    { length: SEARCH_SERMON_LIMIT },
    (_, i) => `Part ${SEARCH_SERMON_LIMIT + 1 - i}`,
  )
  const names = (found: Awaited<ReturnType<typeof searchSermons>>) => ({
    speakers: found?.speakers.map((speaker) => speaker.name),
    series: found?.series.map((series) => series.title),
  })

  describe('of sermons', () => {
    it('finds the newest matching sermons, and how many there are', async () => {
      const found = await searchSermons(payload, 'grace')
      expect(found?.sermons.totalDocs).toBe(SEARCH_SERMON_LIMIT + 1)
      expect(titles(found)).toEqual(newestParts)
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

    it('looks for nothing without words or a passage, as the sermon list finds nothing', async () => {
      const find = vi.spyOn(payload, 'find')
      try {
        for (const q of ['?!', '%', '🙏', '', '   '])
          expect(await searchSermons(payload, q)).toBeNull()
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
    const metadata = async (q?: string | string[]) => {
      const { generateMetadata } = await import('@/app/(frontend)/search/page')
      return generateMetadata({ searchParams: Promise.resolve({ q }) })
    }
    const headings = (html: string, level = 2) =>
      [...html.matchAll(new RegExp(`<h${level}[^>]*>(.*?)</h${level}>`, 'g'))].map(
        ([, text]) => text,
      )
    const NOTHING_FOUND = 'No sermons, speakers or series match'
    const links = (html: string) =>
      [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => ({
        href: href.replace(/&amp;/g, '&'),
        text,
      }))

    it('shows sermons, speakers and series, each in a section', async () => {
      const html = await searchPage('grace')
      expect(headings(html)).toEqual(['Sermons', 'Series'])
      expect(links(html)).toEqual(
        expect.arrayContaining([
          { href: '/sermons?q=grace', text: `See all ${SEARCH_SERMON_LIMIT + 1} sermons` },
          { href: `/sermons/series/${slugs.grace}`, text: 'Amazing Grace' },
        ]),
      )
      expect(html).not.toContain(NOTHING_FOUND)
    })

    it('has the site’s page heading, as the other pages do', async () => {
      for (const q of [undefined, 'grace', 'zzzz']) {
        const html = await searchPage(q)
        expect(html).toContain('data-header-overlay')
        expect(headings(html, 1)).toEqual(['Search'])
      }
    })

    it('lists the speakers and series it finds as their own pages do, with their sermons', async () => {
      const html = await searchPage('grace')
      // Every part is in the series, the latest on the 5th of its month in 2023 (July, for 7 parts)
      expect(headings(html, 3)).toContain(
        `<a class="hover:underline" href="/sermons/series/${slugs.grace}">Amazing Grace</a>`,
      )
      const month = new Date(Date.UTC(2023, SEARCH_SERMON_LIMIT, 5)).toLocaleDateString('en-US', {
        month: 'long',
        timeZone: 'UTC',
      })
      expect(html).toMatch(
        new RegExp(
          `Amazing Grace</a></h3><p[^>]*>${SEARCH_SERMON_LIMIT + 1} sermons.*most recent.*${month} 5, 2023`,
        ),
      )

      const speakers = await searchPage('álvarez')
      expect(speakers).toMatch(/José Álvarez<\/a><\/h3><p[^>]*>2 sermons.*February 2, 2025/)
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

    it('shows just the box for an empty search, looking nothing up', async () => {
      const find = vi.spyOn(payload, 'find')
      try {
        for (const q of [undefined, '', '   ']) {
          const html = await searchPage(q)
          expect(headings(html)).toEqual([])
          expect(html).toMatch(/<input[^>]*name="q"/)
          expect(html).not.toContain(NOTHING_FOUND)
        }
        expect(find).not.toHaveBeenCalled()
      } finally {
        find.mockRestore()
      }
      expect(cachedNames()).toEqual([])
    })

    it('leaves the box the site’s own focus outline', async () => {
      const box = /<input[^>]*name="q"[^>]*>/.exec(await searchPage())?.[0] ?? ''
      const classes = /class="([^"]*)"/.exec(box)?.[1].split(' ') ?? []
      expect(classes).toContain('border-navy')
      // An outline or ring of its own would replace globals.css' 3px one, as it once did
      expect(classes.filter((name) => /(^|:)(outline|ring)(-|$)/.test(name))).toEqual([])
    })

    it('says when nothing is found, and links to all the sermons', async () => {
      const html = await searchPage('zzzz')
      expect(headings(html)).toEqual([])
      expect(html).toContain(`${NOTHING_FOUND} “zzzz”.`)
      expect(links(html)).toContainEqual({ href: '/sermons', text: 'see all sermons' })

      // It repeats the search, which may be one long word or a pasted address: that wraps, rather
      // than widening the page past a phone's screen
      const long = await searchPage(`https://example.com/${'z'.repeat(80)}`)
      expect(long).toMatch(
        new RegExp(`<p class="[^"]*\\[overflow-wrap:anywhere\\][^"]*">${NOTHING_FOUND}`),
      )
    })

    it('shows what was searched for in the box', async () => {
      expect(await searchPage('  living   water ')).toMatch(/<input[^>]*value="living water"/)
      // As the sermon search reads it: the first one, at most 100 characters
      expect(await searchPage(['zzzz', 'grace'])).toContain(`${NOTHING_FOUND} “zzzz”.`)
      const long = await searchPage(`zzzz ${'y'.repeat(200)}`)
      expect(long).toMatch(new RegExp(`<input[^>]*value="zzzz ${'y'.repeat(95)}"`))
      expect(long).toContain(`“zzzz ${'y'.repeat(95)}”`)
    })

    it('keeps searches out of search engines, under the search page’s own address', async () => {
      const page = await metadata()
      expect(page).toMatchObject({
        title: 'Search | Coloma Bible Church',
        description: expect.stringContaining('sermons'),
        alternates: { canonical: '/search' },
      })
      expect(page.robots).toBeUndefined()
      // Nothing to search for is the page itself
      expect((await metadata('   ')).robots).toBeUndefined()

      for (const q of ['grace', ['grace'], 'zzzz']) {
        expect(await metadata(q)).toMatchObject({
          alternates: { canonical: '/search' },
          robots: { index: false, follow: true },
        })
      }
    })

    // Was: "Search" for every search, so a browser's tabs and history couldn't tell them apart
    it('titles each search by what was searched for, as the box shows it', async () => {
      expect((await metadata('grace')).title).toBe(
        'Search results for “grace” | Coloma Bible Church',
      )
      expect((await metadata(['  living   water ', 'grace'])).title).toBe(
        'Search results for “living water” | Coloma Bible Church',
      )
      // Nothing to search for is the search page itself
      expect((await metadata('   ')).title).toBe('Search | Coloma Bible Church')
    })

    it('searches sermons for the shortened words', async () => {
      const searched = async (q: string) => {
        const find = vi.spyOn(payload, 'find')
        try {
          await searchPage(q)
          return JSON.stringify(
            find.mock.calls.find(([args]) => args.collection === 'sermons')?.[0],
          )
        } finally {
          find.mockRestore()
        }
      }
      const eight = 'one two three four five six seven eight'
      const long = await searched(`${eight} nine ten`)
      expect(long).toContain(`"searchText":{"like":"${eight}"}`)
      expect(long).not.toContain('nine')

      const longWord = await searched('x'.repeat(500))
      expect(longWord).toContain(`"like":"${'x'.repeat(100)}"`)
      expect(longWord).not.toContain('x'.repeat(101))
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
