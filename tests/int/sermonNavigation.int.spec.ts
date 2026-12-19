// @vitest-environment node
import type { Payload } from 'payload'
import { createElement, type ReactNode } from 'react'
import {
  getRedirectStatusCodeFromError,
  getURLFromRedirectError,
} from 'next/dist/client/components/redirect'
import { prerender } from 'react-dom/static'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest'

import { kebab, sermonSlug, SERVICES, type Service } from '@/sermons/services'
import { getSermons, SERMONS_PER_PAGE } from '@/sermons/queries'
import { SERMONS_TAG } from '@/utilities/cacheTags'
import { breadcrumbTrail, innerPageColumn } from '../helpers/innerPage'
import { startTestPayload } from '../helpers/testPayload'

// Next.js' data cache, as in sermonQueries.int.spec.ts: one entry per function and arguments, and
// a cached function called inside another fails, as Next.js would run it every time. Expiring a
// tag drops what's cached under it.
const dataCache = vi.hoisted(() => ({
  entries: new Map<string, { name: string; args: unknown[]; tags: string[]; value: string }>(),
}))
vi.mock('next/cache', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  const running = new AsyncLocalStorage<string>()
  return {
    unstable_cache: (
      fn: (...args: unknown[]) => Promise<unknown>,
      keyParts: string[],
      { tags = [] }: { tags?: string[] } = {},
    ) => {
      const name = keyParts.slice(1).join(',') /* after the build's id (src/utilities/cache.ts) */
      return async (...args: unknown[]) => {
        const outer = running.getStore()
        if (outer) throw new Error(`${name} is called inside ${outer}, which Next.js won't cache`)
        const key = `${name}:${JSON.stringify(args)}`
        if (!dataCache.entries.has(key)) {
          const value = await running.run(name, () => fn(...args))
          dataCache.entries.set(key, { name, args, tags, value: JSON.stringify(value) })
        }
        return JSON.parse(dataCache.entries.get(key)!.value)
      }
    },
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn((tag: string) => {
      for (const [key, entry] of dataCache.entries) {
        if (entry.tags.includes(tag)) dataCache.entries.delete(key)
      }
    }),
  }
})

// Pages render here without a request or Next.js' router
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: false }),
  headers: async () => new Headers(),
}))
// The sermon page's outline (none here) and live preview need Payload's admin styles
vi.mock('@/components/RichText', () => ({ default: () => null }))
vi.mock('@/components/LivePreviewListener', () => ({ LivePreviewListener: () => null }))
const router = vi.hoisted(() => ({ push: () => {} }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => router,
}))

const cachedNames = () => [...dataCache.entries.values()].map(({ name }) => name)
const cachedArgs = (name: string) =>
  [...dataCache.entries.values()].filter((entry) => entry.name === name).map(({ args }) => args)

/** A page's HTML, once its async components have finished */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return new Response(prelude).text()
}

// The links in some HTML, as [href, text]
const links = (markup: string) =>
  [...markup.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => [
    href.replace(/&amp;/g, '&'),
    text.replace(/<[^>]+>/g, ''),
  ])

// The titles of the sermons a page's list links to, in order. Not the Latest Sermon above the
// archive, nor the play buttons' links to the player.
const sermonLinks = (markup: string) =>
  links(markup.slice(Math.max(0, markup.indexOf('id="sermon-archive"'))))
    .filter(([href, text]) => href.startsWith('/sermons/20') && !href.includes('#') && text)
    .map(([, text]) => text)

/** What a page threw: a redirect's address and status, or Next.js' code for "not found" */
async function thrown(page: Promise<unknown>) {
  const error = await page.then(
    () => {
      throw new Error('The page rendered')
    },
    (error: Error & { digest?: string }) => error,
  )
  if (error.digest?.startsWith('NEXT_REDIRECT')) {
    return {
      redirect: getURLFromRedirectError(error as never),
      status: getRedirectStatusCodeFromError(error as never),
    }
  }
  return { digest: error.digest }
}

const params = <T>(value: T) => ({ params: Promise.resolve(value) })
const searchParams = (value: Record<string, string | string[]>) => ({
  searchParams: Promise.resolve(value),
})
// A series', speaker's or service's page: its parameters and its address's search
const pageArgs = <T>(value: T, search: Record<string, string | string[]> = {}) => ({
  ...params(value),
  ...searchParams(search),
})

const BIO = 'Beth has preached at Coloma since 2020.'

describe('sermon navigation', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const slugs: Record<string, string> = {}
  const updatedAt: Record<string, string> = {}
  const context = { disableRevalidate: true }
  let find: MockInstance<Payload['find']>

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermon-navigation'))

    const speaker = async (name: string, about: { role?: string; bio?: string } = {}) => {
      const doc = await payload.create({
        collection: 'speakers',
        data: { name, slug: kebab(name), ...about },
        context,
      })
      slugs[name] = doc.slug
      return doc.id
    }
    const series = async (title: string) => {
      const doc = await payload.create({
        collection: 'series',
        data: { title, slug: kebab(title) },
        context,
      })
      slugs[title] = doc.slug
      return doc.id
    }
    const andrew = await speaker('Andrew Adams')
    const beth = await speaker('Beth Brown', { role: 'Pastor', bio: BIO })
    const carl = await speaker('Carl Draft')
    const john = await series('The Gospel of John')
    const ascents = await series('Songs of Ascents')
    const hidden = await series('Coming Soon')
    await series('Not Started')

    const sermon = async (
      title: string,
      date: string,
      service: Service,
      speaker: number,
      series?: number,
      draft = false,
    ) => {
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          title,
          slug: sermonSlug(date, title),
          date,
          service,
          speaker,
          series,
          passages: [{ book: 'John', startChapter: 3 }],
          _status: draft ? 'draft' : 'published',
        },
        draft,
        context,
      })
      slugs[title] = doc.slug
      updatedAt[title] = doc.updatedAt
    }

    // More than a page of morning sermons, most of them in one series
    for (let i = 0; i <= SERMONS_PER_PAGE; i++) {
      const date = new Date(Date.UTC(2022, 0, 2 + 7 * i, 16)).toISOString()
      await sermon(`Psalm ${120 + i}`, date, 'morning', beth, ascents)
    }
    await sermon('Born Again', '2024-03-10T15:00:00.000Z', 'morning', andrew, john)
    await sermon('Living Water', '2025-02-02T16:00:00.000Z', 'morning', andrew, john)
    await sermon('God So Loved the World', '2025-01-05T23:00:00.000Z', 'evening', beth)
    await sermon('Saved by Grace', '2024-01-01T03:00:00.000Z', 'sunday-school', beth)
    await sermon('Secret Draft', '2025-03-01T16:00:00.000Z', 'other', carl, hidden, true)
    // Starting Payload and making these records can pass a minute when the whole suite runs at once
  }, 180_000)

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    dataCache.entries.clear()
    find = vi.spyOn(payload, 'find')
  })

  afterEach(() => {
    find.mockRestore()
  })

  describe('the lists of series, speakers and services', () => {
    const indexes = async () => ({
      series: await import('@/app/(frontend)/sermons/series/page'),
      speakers: await import('@/app/(frontend)/sermons/speakers/page'),
      services: await import('@/app/(frontend)/sermons/services/page'),
    })

    it('list the series with sermons, the latest first, with how many and when', async () => {
      const { series } = await indexes()
      const markup = await html(series.default())
      expect(links(markup)).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/series?sort=name', 'A–Z'],
        [`/sermons/series/${slugs['The Gospel of John']}`, 'The Gospel of John'],
        [`/sermons/series/${slugs['Songs of Ascents']}`, 'Songs of Ascents'],
      ])
      expect(markup).toMatch(/Sort by.*<span aria-current="true"[^>]*>Most recent<\/span>/)
      expect(markup).toContain('Sermons by series</h1>')
      // The last psalm was preached 20 weeks after the first, on May 22, 2022
      expect(markup).toMatch(/21 sermons.*most recent.*May 22, 2022/)
      expect(markup).toMatch(/2 sermons.*most recent.*February 2, 2025/)
      // Not a series that has only a draft, or none at all
      expect(markup).not.toContain('Coming Soon')
      expect(markup).not.toContain('Not Started')
    })

    it('sort by the most recent sermon, ties by name, or by name alone', async () => {
      const { indexOrder, sortEntries } = await import('@/components/Sermons/SermonIndex')
      const entries = [
        { name: 'beth', latest: '2025-01-05T23:00:00.000Z' },
        { name: 'Andrew', latest: '2024-03-10T15:00:00.000Z' },
        { name: 'Carl', latest: '2025-01-05T23:00:00.000Z' },
        { name: 'Dan' },
      ]
      expect(sortEntries(entries, 'recent').map((e) => e.name)).toEqual([
        'beth',
        'Carl',
        'Andrew',
        'Dan',
      ])
      expect(sortEntries(entries, 'name').map((e) => e.name)).toEqual([
        'Andrew',
        'beth',
        'Carl',
        'Dan',
      ])
      expect(indexOrder({ sort: ['name', 'size'] })).toBe('name')
      expect(indexOrder({ sort: 'Name' })).toBe('recent')
      expect(indexOrder({})).toBe('recent')
    })

    it('list series A–Z when asked, and drop an empty sort', async () => {
      const { series } = await indexes()
      const markup = await html(series.default(searchParams({ sort: 'name' })))
      expect(links(markup)).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/series', 'Most recent'],
        [`/sermons/series/${slugs['Songs of Ascents']}`, 'Songs of Ascents'],
        [`/sermons/series/${slugs['The Gospel of John']}`, 'The Gospel of John'],
      ])
      expect(markup).toMatch(/<span aria-current="true"[^>]*>A–Z<\/span>/)
      // Anything else is the usual order
      expect(links(await html(series.default(searchParams({ sort: 'size' })))).slice(2)).toEqual(
        links(await html(series.default())).slice(2),
      )
      expect(await thrown(series.default(searchParams({ sort: '' })))).toEqual({
        redirect: '/sermons/series',
        status: 308,
      })
    })

    it('list the speakers with sermons, the most recent first or A–Z, and the services in order', async () => {
      const { speakers, services } = await indexes()
      expect(links(await html(speakers.default())).slice(1)).toEqual([
        ['/sermons/speakers?sort=name', 'A–Z'],
        [`/sermons/speakers/${slugs['Andrew Adams']}`, 'Andrew Adams'],
        [`/sermons/speakers/${slugs['Beth Brown']}`, 'Beth Brown'],
      ])
      expect(await html(speakers.default())).toMatch(/Beth Brown.*23 sermons/)
      expect(links(await html(speakers.default(searchParams({ sort: 'name' })))).slice(1)).toEqual([
        ['/sermons/speakers', 'Most recent'],
        [`/sermons/speakers/${slugs['Andrew Adams']}`, 'Andrew Adams'],
        [`/sermons/speakers/${slugs['Beth Brown']}`, 'Beth Brown'],
      ])
      expect(await thrown(speakers.default(searchParams({ sort: '', page: '1' })))).toEqual({
        redirect: '/sermons/speakers',
        status: 308,
      })

      const markup = await html(services.default())
      expect(links(markup).slice(1)).toEqual([
        ['/sermons/services/sunday-school', 'Sunday School'],
        ['/sermons/services/morning', 'Morning Worship'],
        ['/sermons/services/evening', 'Evening Worship'],
      ])
      expect(markup).toMatch(/Morning Worship.*23 sermons.*Evening Worship.*1 sermon\b/)
    })

    it('come from the cached filter choices, without queries of their own', async () => {
      const { series, speakers, services } = await indexes()
      await html(series.default())
      find.mockClear()
      await html(speakers.default())
      await html(services.default())
      await html(series.default())
      expect(find).not.toHaveBeenCalled()
      expect(cachedNames()).toEqual(['sermon-facets'])
    })

    it('have their own titles and addresses', async () => {
      const { series, speakers, services } = await indexes()
      expect(series.metadata).toMatchObject({
        title: 'Sermons by series | Coloma Bible Church',
        alternates: { canonical: '/sermons/series' },
      })
      expect(speakers.metadata).toMatchObject({
        title: 'Sermons by speaker | Coloma Bible Church',
        alternates: { canonical: '/sermons/speakers' },
      })
      expect(services.metadata).toMatchObject({
        title: 'Sermons by service | Coloma Bible Church',
        alternates: { canonical: '/sermons/services' },
      })
      expect(series.metadata.robots).toBeUndefined()
    })

    it('lead back to Sermons, in the wide column the inner pages’ lists share', async () => {
      const { series, speakers, services } = await indexes()
      for (const page of [series.default(), speakers.default(), services.default()]) {
        const markup = await html(page)
        expect(breadcrumbTrail(markup)).toEqual([['/sermons', 'Sermons']])
        expect(innerPageColumn(markup)).toBe('wide')
      }
    })

    it('are linked from the sermon list, whose heading names the page to screen readers', async () => {
      const { default: SermonsPage } = await import('@/app/(frontend)/sermons/page')
      const markup = await html(SermonsPage(searchParams({})))
      // Looks as designed ("Listen Now"), and reads as "Sermons: Listen Now"
      expect(markup).toMatch(/<h1[^>]*><span class="sr-only">Sermons: <\/span>Listen Now<\/h1>/)
      expect(links(markup)).toEqual(
        expect.arrayContaining([
          ['/sermons/series', 'series'],
          ['/sermons/speakers', 'speaker'],
          ['/sermons/services', 'service'],
        ]),
      )
    })
  })

  describe('a service’s page', () => {
    const servicePage = () => import('@/app/(frontend)/sermons/services/[service]/page')

    it('lists all the service’s sermons, newest first, a page at a time', async () => {
      const { default: ServicePage } = await servicePage()
      const markup = await html(ServicePage(pageArgs({ service: 'morning' })))
      expect(markup).toMatch(/>Service<\/p><\/div><h1[^>]*>Morning Worship<\/h1>/)
      expect(markup).toContain('23 sermons</h2>')
      const sermons = sermonLinks(markup)
      expect(sermons).toHaveLength(SERMONS_PER_PAGE)
      expect(sermons.slice(0, 3)).toEqual(['Living Water', 'Born Again', 'Psalm 140'])
      expect(links(markup)).toContainEqual(['/sermons/services/morning?page=2', 'Next'])
      expect(markup).not.toContain('See all')
      // Not the service each sermon is from, which the page is about
      expect(links(markup).map(([, text]) => text)).not.toContain('Morning Worship')
      // The same cached list as /sermons?service=morning
      expect(cachedArgs('sermon-list')).toEqual([[{ page: 1, service: 'morning' }, {}]])

      const second = await html(ServicePage(pageArgs({ service: 'morning' }, { page: '2' })))
      expect(sermonLinks(second)).toEqual(['Psalm 122', 'Psalm 121', 'Psalm 120'])
      expect(links(second)).toContainEqual(['/sermons/services/morning', 'Previous'])
      expect(cachedArgs('sermon-list')).toEqual([
        [{ page: 1, service: 'morning' }, {}],
        [{ page: 2, service: 'morning' }, {}],
      ])
    })

    it('lists them oldest first when asked, from page to page', async () => {
      const { default: ServicePage } = await servicePage()
      const markup = await html(ServicePage(pageArgs({ service: 'morning' }, { sort: 'oldest' })))
      expect(sermonLinks(markup).slice(0, 2)).toEqual(['Psalm 120', 'Psalm 121'])
      expect(links(markup)).toContainEqual(['/sermons/services/morning?sort=oldest&page=2', 'Next'])

      const second = await html(
        ServicePage(pageArgs({ service: 'morning' }, { sort: 'oldest', page: '2' })),
      )
      expect(sermonLinks(second)).toEqual(['Psalm 140', 'Born Again', 'Living Water'])
      expect(second).toMatch(/<a aria-current="true"[^>]*>Oldest first<\/a>/)
      // Either order starts again from the first page
      expect(links(second)).toEqual(
        expect.arrayContaining([
          ['/sermons/services/morning', 'Newest first'],
          ['/sermons/services/morning?sort=oldest', 'Oldest first'],
          ['/sermons/services/morning?sort=oldest', 'Previous'],
        ]),
      )
    })

    it('lists them all when they fit, without pages or orders for one sermon', async () => {
      const { default: ServicePage } = await servicePage()
      const markup = await html(ServicePage(pageArgs({ service: 'evening' })))
      expect(markup).toContain('Evening Worship</h1>')
      expect(markup).toContain('1 sermon</h2>')
      expect(sermonLinks(markup)).toEqual(['God So Loved the World'])
      expect(markup).not.toContain('Pages of sermons')
      expect(markup).not.toContain('Sort sermons')
    })

    it('says when a service has no sermons yet, and keeps the page out of search engines', async () => {
      const { default: ServicePage, generateMetadata } = await servicePage()
      await html(ServicePage(pageArgs({ service: 'morning' })))
      find.mockClear()
      // Only a draft is from "other"
      const markup = await html(ServicePage(pageArgs({ service: 'other' })))
      expect(markup).toContain('Other</h1>')
      expect(markup).toContain('No sermons yet.</h2>')
      expect(markup).not.toContain('Secret Draft')
      // The filter choices answer it, without a query
      expect(find).not.toHaveBeenCalled()
      expect(await generateMetadata(pageArgs({ service: 'other' }))).toMatchObject({
        robots: { index: false },
      })
    })

    it('has a title like the other lists’, and an address of its own for each page', async () => {
      const { generateMetadata } = await servicePage()
      const metadata = await generateMetadata(pageArgs({ service: 'sunday-school' }))
      expect(metadata).toMatchObject({
        title: 'Service: Sunday School | Coloma Bible Church',
        description: 'Sunday School sermons at Coloma Bible Church, newest first.',
        alternates: { canonical: '/sermons/services/sunday-school' },
      })
      expect(metadata.robots).toBeUndefined()

      // Each page past the first says which it is, as Bulletins' do
      const second = await generateMetadata(pageArgs({ service: 'morning' }, { page: '2' }))
      expect(second).toMatchObject({
        title: 'Service: Morning Worship, page 2 | Coloma Bible Church',
        alternates: { canonical: '/sermons/services/morning?page=2' },
      })
      expect(second.robots).toBeUndefined()
      // Oldest first lists the same sermons as the pages newest first
      expect(
        await generateMetadata(pageArgs({ service: 'morning' }, { sort: 'oldest', page: '2' })),
      ).toMatchObject({
        alternates: { canonical: '/sermons/services/morning?sort=oldest&page=2' },
        robots: { index: false },
      })
    })

    // The labels are the church calendar's event titles (and Other)
    it('are named as the calendar names its services', () => {
      expect(SERVICES.map(({ label }) => label)).toEqual([
        'Sunday School',
        'Morning Worship',
        'Evening Worship',
        'Other',
      ])
    })

    it('exists for each service and no other', async () => {
      const { default: ServicePage, generateMetadata } = await servicePage()
      for (const { label, value } of SERVICES) {
        expect(await html(ServicePage(pageArgs({ service: value })))).toContain(`${label}</h1>`)
      }
      expect(await thrown(ServicePage(pageArgs({ service: 'midnight' })))).toEqual({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      })
      expect(await generateMetadata(pageArgs({ service: 'midnight' }))).toEqual({})
    })

    it('is linked from sermon lists and sermon pages', async () => {
      const { SermonList } = await import('@/components/Sermons/SermonList')
      const { docs } = await getSermons({ page: 1, service: 'evening' })
      expect(links(await html(createElement(SermonList, { sermons: docs })))).toContainEqual([
        '/sermons/services/evening',
        'Evening Worship',
      ])

      const { default: SermonPage } = await import('@/app/(frontend)/sermons/[slug]/page')
      const markup = await html(SermonPage(params({ slug: slugs['Saved by Grace'] })))
      expect(links(markup)).toContainEqual(['/sermons/services/sunday-school', 'Sunday School'])
    })
  })

  describe('a series’ or speaker’s page', () => {
    const pages = async () => ({
      series: await import('@/app/(frontend)/sermons/series/[slug]/page'),
      speaker: await import('@/app/(frontend)/sermons/speakers/[slug]/page'),
      service: await import('@/app/(frontend)/sermons/services/[service]/page'),
    })

    it('lists all the series’ sermons, newest first, a page at a time', async () => {
      const { series } = await pages()
      const slug = slugs['Songs of Ascents']
      const markup = await html(series.default(pageArgs({ slug })))
      expect(markup).toMatch(/>Sermon series<\/p><\/div><h1[^>]*>Songs of Ascents<\/h1>/)
      expect(markup).toContain('21 sermons</h2>')
      const sermons = sermonLinks(markup)
      expect(sermons).toHaveLength(SERMONS_PER_PAGE)
      expect(sermons[0]).toBe('Psalm 140')
      expect(links(markup)).toContainEqual([`/sermons/series/${slug}?page=2`, 'Next'])
      expect(markup).not.toContain('See all')
      // Not the series each sermon is in, which the page is about
      expect(links(markup).map(([, text]) => text)).not.toContain('Songs of Ascents')
      // The same cached list as /sermons?series=…
      expect(cachedArgs('sermon-list').map(([key]) => key)).toEqual([{ page: 1, series: slug }])

      const second = await html(series.default(pageArgs({ slug }, { page: '2' })))
      expect(sermonLinks(second)).toEqual(['Psalm 120'])
      expect(links(second)).toContainEqual([`/sermons/series/${slug}`, 'Previous'])
    })

    it('lists them oldest first when asked', async () => {
      const { series } = await pages()
      const slug = slugs['Songs of Ascents']
      const markup = await html(series.default(pageArgs({ slug }, { sort: 'oldest' })))
      expect(sermonLinks(markup).slice(0, 2)).toEqual(['Psalm 120', 'Psalm 121'])
      expect(markup).toMatch(/<a aria-current="true"[^>]*>Oldest first<\/a>/)
      expect(links(markup)).toEqual(
        expect.arrayContaining([
          [`/sermons/series/${slug}`, 'Newest first'],
          [`/sermons/series/${slug}?sort=oldest`, 'Oldest first'],
          [`/sermons/series/${slug}?sort=oldest&page=2`, 'Next'],
        ]),
      )
      const second = await html(series.default(pageArgs({ slug }, { sort: 'oldest', page: '2' })))
      expect(sermonLinks(second)).toEqual(['Psalm 140'])
    })

    it('shows a speaker’s role under their name, then their bio and sermons', async () => {
      const { speaker } = await pages()
      const markup = await html(speaker.default(pageArgs({ slug: slugs['Beth Brown'] })))
      expect(markup).toMatch(
        />Speaker<\/p><\/div><h1[^>]*>Beth Brown<\/h1><div[^>]*><p[^>]*>Pastor<\/p>/,
      )
      expect(markup).toContain(BIO)
      expect(markup).toContain('23 sermons</h2>')
      expect(sermonLinks(markup).slice(0, 3)).toEqual([
        'God So Loved the World',
        'Saved by Grace',
        'Psalm 140',
      ])
      // Not who preached each sermon, which the page is about
      expect(links(markup).map(([, text]) => text)).not.toContain('Beth Brown')

      // Without a role, the name stands alone
      const andrew = await html(
        speaker.default(pageArgs({ slug: slugs['Andrew Adams'] }, { sort: 'oldest' })),
      )
      expect(andrew).toMatch(
        />Speaker<\/p><\/div><h1[^>]*>Andrew Adams<\/h1><\/div><\/div><\/div><\/section>/,
      )
      expect(andrew).toContain('2 sermons</h2>')
      expect(sermonLinks(andrew)).toEqual(['Born Again', 'Living Water'])
      expect(andrew).not.toContain('Pages of sermons')
    })

    it('say when there are no sermons yet, and keep the page out of search engines', async () => {
      const { series, speaker } = await pages()
      // One series has only a draft, the other nothing at all
      for (const title of ['Coming Soon', 'Not Started']) {
        const markup = await html(series.default(pageArgs({ slug: slugs[title] })))
        expect(markup).toContain(`${title}</h1>`)
        expect(markup).toContain('No sermons yet.</h2>')
        expect(markup).not.toContain('Secret Draft')
        expect(markup).not.toContain('Sort sermons')
        expect(await series.generateMetadata(pageArgs({ slug: slugs[title] }))).toMatchObject({
          robots: { index: false },
        })
      }
      const carl = await html(speaker.default(pageArgs({ slug: slugs['Carl Draft'] })))
      expect(carl).toContain('No sermons yet.</h2>')
    })

    it('are not found for any other slug', async () => {
      const { series, speaker } = await pages()
      const notFound = { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' }
      expect(await thrown(series.default(pageArgs({ slug: 'no-such-series' })))).toEqual(notFound)
      expect(await thrown(speaker.default(pageArgs({ slug: 'nobody' })))).toEqual(notFound)
      expect(await series.generateMetadata(pageArgs({ slug: 'no-such-series' }))).toEqual({})
      expect(await speaker.generateMetadata(pageArgs({ slug: 'nobody' }))).toEqual({})
    })

    // Next.js decodes /sermons/series/%25 to "%", which the pages decoded again, logging a URIError
    it('are not found, without an error, at an address that can’t be decoded', async () => {
      const { series, speaker } = await pages()
      for (const page of [series, speaker]) {
        expect(await thrown(page.default(pageArgs({ slug: '%' })))).toEqual({
          digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
        })
        expect(await page.generateMetadata(pageArgs({ slug: '%' }))).toEqual({})
      }
      // Without asking the database
      expect(find).not.toHaveBeenCalled()
    })

    it('drop empty parameters and the first page from their addresses, like the services’', async () => {
      const { series, speaker, service } = await pages()
      const slug = slugs['Songs of Ascents']
      expect(await thrown(series.default(pageArgs({ slug }, { page: '1', sort: '' })))).toEqual({
        redirect: `/sermons/series/${slug}`,
        status: 308,
      })
      const beth = slugs['Beth Brown']
      expect(
        await thrown(speaker.default(pageArgs({ slug: beth }, { sort: 'oldest', page: '1' }))),
      ).toEqual({ redirect: `/sermons/speakers/${beth}?sort=oldest`, status: 308 })
      expect(
        await thrown(service.default(pageArgs({ service: 'morning' }, { page: '1' }))),
      ).toEqual({ redirect: '/sermons/services/morning', status: 308 })
    })

    it('have titles like the other lists’, and addresses of their own', async () => {
      const { series, speaker } = await pages()
      const slug = slugs['Songs of Ascents']
      const metadata = await series.generateMetadata(pageArgs({ slug }))
      expect(metadata).toMatchObject({
        title: 'Sermon series: Songs of Ascents | Coloma Bible Church',
        description: 'A sermon series at Coloma Bible Church.',
        alternates: { canonical: `/sermons/series/${slug}` },
      })
      expect(metadata.robots).toBeUndefined()
      const beth = slugs['Beth Brown']
      expect(await speaker.generateMetadata(pageArgs({ slug: beth }, { page: '2' }))).toMatchObject(
        {
          title: 'Speaker: Beth Brown, page 2 | Coloma Bible Church',
          description: BIO,
          alternates: { canonical: `/sermons/speakers/${beth}?page=2` },
        },
      )
      // A speaker without a bio is described in a sentence
      expect(
        await speaker.generateMetadata(pageArgs({ slug: slugs['Andrew Adams'] })),
      ).toMatchObject({ description: 'Sermons by Andrew Adams at Coloma Bible Church.' })
      // Oldest first lists the same sermons as the pages newest first
      expect(await series.generateMetadata(pageArgs({ slug }, { sort: 'oldest' }))).toMatchObject({
        title: 'Sermon series: Songs of Ascents, oldest first | Coloma Bible Church',
        alternates: { canonical: `/sermons/series/${slug}?sort=oldest` },
        robots: { index: false },
      })
      // ...named as the order's link is, as on /sermons
      expect(
        (await speaker.generateMetadata(pageArgs({ slug: beth }, { sort: 'oldest', page: '2' })))
          .title,
      ).toBe('Speaker: Beth Brown, oldest first, page 2 | Coloma Bible Church')
    })

    it('lead back to the lists of series, speakers and services, in the lists’ wide column', async () => {
      const { series, speaker, service } = await pages()
      const breadcrumbs = async (page: Promise<ReactNode>) => {
        const markup = await html(page)
        expect(innerPageColumn(markup)).toBe('wide')
        return breadcrumbTrail(markup)
      }
      expect(
        await breadcrumbs(series.default(pageArgs({ slug: slugs['Songs of Ascents'] }))),
      ).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/series', 'Series'],
      ])
      expect(await breadcrumbs(speaker.default(pageArgs({ slug: slugs['Beth Brown'] })))).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/speakers', 'Speakers'],
      ])
      expect(await breadcrumbs(service.default(pageArgs({ service: 'evening' })))).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/services', 'Services'],
      ])
    })
  })

  describe('a sermon’s page', () => {
    const sermonPage = () => import('@/app/(frontend)/sermons/[slug]/page')

    it('leads back to Sermons and its series, in the narrow column for reading', async () => {
      const { default: SermonPage, generateMetadata } = await sermonPage()
      const inSeries = await html(SermonPage(params({ slug: slugs['Born Again'] })))
      expect(breadcrumbTrail(inSeries)).toEqual([
        ['/sermons', 'Sermons'],
        [`/sermons/series/${slugs['The Gospel of John']}`, 'The Gospel of John'],
      ])
      expect(innerPageColumn(inSeries)).toBe('narrow')
      const alone = await html(SermonPage(params({ slug: slugs['God So Loved the World'] })))
      expect(breadcrumbTrail(alone)).toEqual([['/sermons', 'Sermons']])
      // At the address the site links to it by
      expect(await generateMetadata(params({ slug: slugs['Born Again'] }))).toMatchObject({
        alternates: { canonical: `/sermons/${slugs['Born Again']}` },
      })
    })

    // Was: the speaker's name underlined only under the mouse, the same color as the date beside
    // it, and a dot that screen readers read out
    it('links its speaker, underlined, and joins the day to it as the lists do', async () => {
      const { default: SermonPage } = await sermonPage()
      const markup = await html(SermonPage(params({ slug: slugs['Born Again'] })))
      const speaker = `/sermons/speakers/${slugs['Andrew Adams']}`
      expect(markup).toContain(
        `<a class="underline hover:no-underline" href="${speaker}">Andrew Adams</a>` +
          '<span class="sr-only">,</span><span aria-hidden="true">\u00a0·</span>\u00a0<time',
      )
      // The player's place, which links to it (#listen) bring into view below the header, by the
      // page's own scroll padding alone
      expect(markup).toContain('<div id="listen">')
    })

    // Next.js decodes /sermons/%25 to "%", which the page decoded again, logging a URIError
    it('is not found, without an error, at an address that can’t be decoded', async () => {
      const { default: SermonPage, generateMetadata } = await sermonPage()
      expect(await thrown(SermonPage(params({ slug: '%' })))).toEqual({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      })
      expect(await generateMetadata(params({ slug: '%' }))).toEqual({})
      expect(find).not.toHaveBeenCalled()
    })

    it('is titled by its sermon, with the date when another on the site has the same title', async () => {
      const { generateMetadata } = await sermonPage()
      const title = async (slug: string) => (await generateMetadata(params({ slug }))).title
      expect(await title(slugs['Born Again'])).toBe('Born Again | Coloma Bible Church')

      // Another "Born Again", first as a draft, which isn't on the site
      const data = {
        title: 'Born Again',
        slug: sermonSlug('2023-04-09T15:00:00.000Z', 'Born Again'),
        date: '2023-04-09T15:00:00.000Z',
        service: 'evening' as const,
        _status: 'draft' as const,
      }
      const again = await payload.create({ collection: 'sermons', data, draft: true, context })
      try {
        expect(await title(slugs['Born Again'])).toBe('Born Again | Coloma Bible Church')

        // Published as in the admin, which expires what's cached of the sermons (revalidateSermon)
        await payload.update({
          collection: 'sermons',
          id: again.id,
          data: { _status: 'published' },
        })
        expect(await title(slugs['Born Again'])).toBe(
          'Born Again, March 10, 2024 | Coloma Bible Church',
        )
        expect(await title(again.slug)).toBe('Born Again, April 9, 2023 | Coloma Bible Church')
        // The others keep their titles alone
        expect(await title(slugs['Living Water'])).toBe('Living Water | Coloma Bible Church')
      } finally {
        await payload.delete({ collection: 'sermons', id: again.id, context })
      }
    })

    it('looks for the same title in one cached list of them, which publishing a sermon expires', async () => {
      const { generateMetadata } = await sermonPage()
      const title = async (slug: string) => (await generateMetadata(params({ slug }))).title
      expect(await title(slugs['Born Again'])).toBe('Born Again | Coloma Bible Church')
      expect(await title(slugs['Living Water'])).toBe('Living Water | Coloma Bible Church')
      // One list for every sermon's page, kept under the sermons' tag
      const titles = [...dataCache.entries.values()].filter(({ name }) => name === 'sermon-titles')
      expect(titles).toMatchObject([{ args: [], tags: [SERMONS_TAG] }])
      // ...so a page made again reads nothing from the database
      find.mockClear()
      expect(await title(slugs['Living Water'])).toBe('Living Water | Coloma Bible Church')
      expect(find).not.toHaveBeenCalled()

      // A sermon newly published with the same title shows on the next look
      const date = '2023-05-07T23:00:00.000Z'
      const again = await payload.create({
        collection: 'sermons',
        data: {
          title: 'Living Water',
          slug: sermonSlug(date, 'Living Water'),
          date,
          service: 'evening',
          _status: 'published',
        },
      })
      try {
        expect(cachedNames()).not.toContain('sermon-titles')
        expect(await title(slugs['Living Water'])).toBe(
          'Living Water, February 2, 2025 | Coloma Bible Church',
        )
      } finally {
        await payload.delete({ collection: 'sermons', id: again.id, context })
      }
    })
  })

  describe('the sermon list’s address', () => {
    const sermonsPage = () => import('@/app/(frontend)/sermons/page')

    it('drops the empty fields of a search sent without JavaScript', async () => {
      const { default: SermonsPage } = await sermonsPage()
      const empty = { q: '', series: '', speaker: '', service: '', book: '', chapter: '', year: '' }
      expect(await thrown(SermonsPage(searchParams(empty)))).toEqual({
        redirect: '/sermons',
        status: 308,
      })
      expect(
        await thrown(SermonsPage(searchParams({ ...empty, q: 'grace', year: '2024', page: '1' }))),
      ).toEqual({ redirect: '/sermons?q=grace&year=2024', status: 308 })
      // Without looking anything up
      expect(find).not.toHaveBeenCalled()
    })

    it('leaves a clean address alone, and names it as the page’s own', async () => {
      const { default: SermonsPage, generateMetadata } = await sermonsPage()
      expect(await html(SermonsPage(searchParams({ service: 'evening' })))).toContain(
        'God So Loved the World',
      )
      expect(await generateMetadata(searchParams({}))).toMatchObject({
        title: 'Sermons | Coloma Bible Church',
        alternates: { canonical: '/sermons' },
      })
      // Each page has its own title too
      expect(await generateMetadata(searchParams({ page: '2' }))).toMatchObject({
        title: 'Sermons, page 2 | Coloma Bible Church',
        alternates: { canonical: '/sermons?page=2' },
      })
      expect(
        await generateMetadata(searchParams({ year: '2024', q: 'grace', page: '2' })),
      ).toMatchObject({
        alternates: { canonical: '/sermons?q=grace&year=2024&page=2' },
        robots: { index: false },
      })
    })
  })

  // Was: "Sermons" for every search and order, so a browser's tabs and history, and a screen reader
  // arriving on the page, couldn't tell them apart
  describe('the sermon list’s title', () => {
    const title = async (search: Record<string, string>) => {
      const { generateMetadata } = await import('@/app/(frontend)/sermons/page')
      return String((await generateMetadata(searchParams(search))).title).replace(
        / \| Coloma Bible Church$/,
        '',
      )
    }

    it('names the search with the filters’ own words', async () => {
      const beth = slugs['Beth Brown']
      const ascents = slugs['Songs of Ascents']
      const titles: [Record<string, string>, string][] = [
        [{}, 'Sermons'],
        [{ q: 'grace' }, 'Sermons matching “grace”'],
        [{ q: 'John 3:16' }, 'Sermons on John 3:16'],
        // A book's name alone is a word too, as the count says
        [{ q: 'mark' }, 'Sermons on Mark or mentioning “mark”'],
        [{ series: ascents }, 'Sermons in the series “Songs of Ascents”'],
        [{ speaker: beth }, 'Sermons by Beth Brown'],
        // As the service's own page describes its sermons
        [{ service: 'morning' }, 'Morning Worship sermons'],
        [{ book: 'Isa' }, 'Sermons in Isaiah'],
        [{ book: 'Isa', chapter: '53' }, 'Sermons in Isaiah 53'],
        [{ year: '2024' }, 'Sermons from 2024'],
        [{ sort: 'oldest' }, 'Sermons, oldest first'],
        [{ page: '2' }, 'Sermons, page 2'],
        [
          {
            q: 'grace',
            series: ascents,
            speaker: beth,
            service: 'morning',
            book: 'John',
            chapter: '3',
            year: '2024',
            sort: 'oldest',
            page: '2',
          },
          'Morning Worship sermons matching “grace” in the series “Songs of Ascents” by Beth Brown in John 3 from 2024, oldest first, page 2',
        ],
        // A speaker or series no sermon has, which the filters don't offer, goes unnamed
        [{ speaker: 'nobody', series: slugs['Not Started'] }, 'Sermons'],
      ]
      for (const [search, expected] of titles) {
        expect(await title(search), JSON.stringify(search)).toBe(expected)
      }
    })

    it('says what was searched for as the count of what was found does', async () => {
      const { default: SermonsPage } = await import('@/app/(frontend)/sermons/page')
      for (const q of ['John 3:16', 'grace']) {
        const markup = (await html(SermonsPage(searchParams({ q })))).replaceAll('<!-- -->', '')
        const count = markup.match(/<p[^>]*role="status"[^>]*>(.*?)<\/p>/)?.[1] ?? ''
        const searched = (await title({ q })).replace(/^Sermons /, '')
        expect(count).toMatch(new RegExp(`^\\d+ sermons? ${searched}`))
      }
    })
  })

  describe('the sermon list’s order', () => {
    const sermonsPage = () => import('@/app/(frontend)/sermons/page')

    it('is newest first, with links to either order that keep the search', async () => {
      const { default: SermonsPage } = await sermonsPage()
      const markup = await html(SermonsPage(searchParams({ service: 'morning', page: '2' })))
      expect(markup).toMatch(/<a aria-current="true"[^>]*>Newest first<\/a>/)
      // Back to the first page in either order
      expect(links(markup)).toEqual(
        expect.arrayContaining([
          ['/sermons?service=morning', 'Newest first'],
          ['/sermons?service=morning&sort=oldest', 'Oldest first'],
        ]),
      )
    })

    it('is oldest first when asked, from page to page and search to search', async () => {
      const { default: SermonsPage, generateMetadata } = await sermonsPage()
      const markup = await html(SermonsPage(searchParams({ sort: 'oldest' })))
      expect(sermonLinks(markup).slice(0, 2)).toEqual(['Psalm 120', 'Psalm 121'])
      expect(markup).toMatch(/<a aria-current="true"[^>]*>Oldest first<\/a>/)
      expect(links(markup)).toContainEqual(['/sermons?sort=oldest&page=2', 'Next'])
      // The search form sends it along
      expect(markup).toContain('<input type="hidden" name="sort" value="oldest"/>')
      // The same sermons as newest first, so not for search engines
      expect(await generateMetadata(searchParams({ sort: 'oldest' }))).toMatchObject({
        alternates: { canonical: '/sermons?sort=oldest' },
        robots: { index: false },
      })
    })
  })

  describe('the sermons sitemap', () => {
    it('lists the sermon lists, and the services, series and speakers with sermons', async () => {
      const { GET } = await import('@/app/(frontend)/(sitemaps)/sermons-sitemap.xml/route')
      const xml = await (await GET()).text()
      const entries = [...xml.matchAll(/<loc>[^<]*?(\/sermons[^<]*)<\/loc>\s*<lastmod>([^<]*)/g)]
      const lastmod = Object.fromEntries(entries.map(([, path, date]) => [path, date]))
      expect(Object.keys(lastmod).slice(0, 7)).toEqual([
        '/sermons',
        '/sermons/series',
        '/sermons/speakers',
        '/sermons/services',
        '/sermons/services/sunday-school',
        '/sermons/services/morning',
        '/sermons/services/evening',
      ])
      // Each changed when its latest sermon did
      expect(lastmod['/sermons/services/evening']).toBe(updatedAt['God So Loved the World'])
      expect(lastmod['/sermons']).toBe(updatedAt['Saved by Grace'])
      // The series and speakers likewise
      expect(lastmod[`/sermons/series/${slugs['The Gospel of John']}`]).toBe(
        updatedAt['Living Water'],
      )
      expect(lastmod[`/sermons/series/${slugs['Songs of Ascents']}`]).toBe(
        updatedAt[`Psalm ${120 + SERMONS_PER_PAGE}`],
      )
      expect(lastmod[`/sermons/speakers/${slugs['Andrew Adams']}`]).toBe(updatedAt['Living Water'])
      expect(lastmod[`/sermons/speakers/${slugs['Beth Brown']}`]).toBe(updatedAt['Saved by Grace'])
      // Then each published sermon
      expect(lastmod[`/sermons/${slugs['Born Again']}`]).toBe(updatedAt['Born Again'])
      expect(entries).toHaveLength(7 + 2 + 2 + SERMONS_PER_PAGE + 1 + 4)
      expect(xml).not.toContain('/sermons/services/other')
      // Not a series or speaker that has only a draft, or none at all
      for (const name of ['Coming Soon', 'Not Started']) {
        expect(xml).not.toContain(`/sermons/series/${slugs[name]}`)
      }
      expect(xml).not.toContain(`/sermons/speakers/${slugs['Carl Draft']}`)
      expect(xml).not.toContain(slugs['Secret Draft'])
    })
  })
})
