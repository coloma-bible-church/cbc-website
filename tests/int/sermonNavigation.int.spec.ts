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

import { kebab, sermonSlug, type Service } from '@/sermons/services'
import { getSermons, SERMONS_PER_PAGE } from '@/sermons/queries'
import { startTestPayload } from '../helpers/testPayload'

// Next.js' data cache, as in sermonQueries.int.spec.ts: one entry per function and arguments, and
// a cached function called inside another fails, as Next.js would run it every time
const dataCache = vi.hoisted(() => ({
  entries: new Map<string, { name: string; args: unknown[]; value: string }>(),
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
          dataCache.entries.set(key, { name, args, value: JSON.stringify(value) })
        }
        return JSON.parse(dataCache.entries.get(key)!.value)
      }
    },
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn(),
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

describe('sermon navigation', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const slugs: Record<string, string> = {}
  const updatedAt: Record<string, string> = {}
  const context = { disableRevalidate: true }
  let find: MockInstance<Payload['find']>

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermon-navigation'))

    const speaker = async (name: string) => {
      const doc = await payload.create({
        collection: 'speakers',
        data: { name, slug: kebab(name) },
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
    const beth = await speaker('Beth Brown')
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
  })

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
        ['/sermons/services/morning', 'Morning worship'],
        ['/sermons/services/evening', 'Evening service'],
      ])
      expect(markup).toMatch(/Morning worship.*23 sermons.*Evening service.*1 sermon\b/)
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

    it('are linked from the sermon list', async () => {
      const { default: SermonsPage } = await import('@/app/(frontend)/sermons/page')
      expect(links(await html(SermonsPage(searchParams({}))))).toEqual(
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

    it('lists the latest sermons of the service, and links to the rest', async () => {
      const { default: ServicePage } = await servicePage()
      const markup = await html(ServicePage(params({ service: 'morning' })))
      expect(markup).toContain('Morning worship</h1>')
      expect(markup).toContain('Latest sermons</h2>')
      const sermons = links(markup).filter(([href]) => href.startsWith('/sermons/20'))
      expect(sermons).toHaveLength(SERMONS_PER_PAGE)
      expect(sermons.slice(0, 3).map(([, text]) => text)).toEqual([
        'Living Water',
        'Born Again',
        'Psalm 140',
      ])
      expect(links(markup)).toContainEqual([
        '/sermons?service=morning',
        'See all 23 sermons from this service',
      ])
      // Not the service each sermon is from, which the page is about
      expect(markup).not.toContain('href="/sermons/services/morning"')
      // The same cached list as /sermons?service=morning
      expect(cachedArgs('sermon-list')).toEqual([[{ page: 1, service: 'morning' }, {}]])
    })

    it('lists them all when they fit', async () => {
      const { default: ServicePage } = await servicePage()
      const markup = await html(ServicePage(params({ service: 'evening' })))
      expect(markup).toContain('Evening service</h1>')
      expect(markup).toContain('>Sermons</h2>')
      expect(markup).not.toContain('See all')
      expect(links(markup).map(([, text]) => text)).toContain('God So Loved the World')
    })

    it('says when a service has no sermons yet, and keeps the page out of search engines', async () => {
      const { default: ServicePage, generateMetadata } = await servicePage()
      await html(ServicePage(params({ service: 'morning' })))
      find.mockClear()
      // Only a draft is from "other"
      const markup = await html(ServicePage(params({ service: 'other' })))
      expect(markup).toContain('Other</h1>')
      expect(markup).toContain('No sermons yet</h2>')
      expect(markup).not.toContain('Secret Draft')
      // The filter choices answer it, without a query
      expect(find).not.toHaveBeenCalled()
      expect(await generateMetadata(params({ service: 'other' }))).toMatchObject({
        robots: { index: false },
      })
    })

    it('has a title and address of its own', async () => {
      const { generateMetadata } = await servicePage()
      const metadata = await generateMetadata(params({ service: 'sunday-school' }))
      expect(metadata).toMatchObject({
        title: 'Sunday School sermons | Coloma Bible Church',
        alternates: { canonical: '/sermons/services/sunday-school' },
      })
      expect(metadata.robots).toBeUndefined()
    })

    it('exists for each service and no other', async () => {
      const {
        default: ServicePage,
        dynamicParams,
        generateMetadata,
        generateStaticParams,
      } = await servicePage()
      expect(generateStaticParams()).toEqual([
        { service: 'sunday-school' },
        { service: 'morning' },
        { service: 'evening' },
        { service: 'other' },
      ])
      expect(dynamicParams).toBe(false)
      expect(await thrown(ServicePage(params({ service: 'midnight' })))).toEqual({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      })
      expect(await generateMetadata(params({ service: 'midnight' }))).toEqual({})
    })

    it('is linked from sermon lists and sermon pages', async () => {
      const { SermonList } = await import('@/components/Sermons/SermonList')
      const { docs } = await getSermons({ page: 1, service: 'evening' })
      expect(links(await html(createElement(SermonList, { sermons: docs })))).toContainEqual([
        '/sermons/services/evening',
        'Evening service',
      ])

      const { default: SermonPage } = await import('@/app/(frontend)/sermons/[slug]/page')
      const markup = await html(SermonPage(params({ slug: slugs['Saved by Grace'] })))
      expect(links(markup)).toContainEqual(['/sermons/services/sunday-school', 'Sunday School'])
    })

    it('is in the breadcrumbs of series and speakers’ pages', async () => {
      const { default: SeriesPage } = await import('@/app/(frontend)/sermons/series/[slug]/page')
      const { default: SpeakerPage } = await import('@/app/(frontend)/sermons/speakers/[slug]/page')
      const series = await html(SeriesPage(params({ slug: slugs['The Gospel of John'] })))
      const speaker = await html(SpeakerPage(params({ slug: slugs['Beth Brown'] })))
      expect(links(series).slice(0, 2)).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/series', 'Series'],
      ])
      expect(links(speaker).slice(0, 2)).toEqual([
        ['/sermons', 'Sermons'],
        ['/sermons/speakers', 'Speakers'],
      ])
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
        alternates: { canonical: '/sermons' },
      })
      expect(await generateMetadata(searchParams({ page: '2' }))).toMatchObject({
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

  describe('the sermons sitemap', () => {
    it('lists the sermon lists, and the services with sermons', async () => {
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
      // Then each published sermon
      expect(lastmod[`/sermons/${slugs['Born Again']}`]).toBe(updatedAt['Born Again'])
      expect(entries).toHaveLength(7 + SERMONS_PER_PAGE + 1 + 4)
      expect(xml).not.toContain('/sermons/services/other')
      expect(xml).not.toContain(slugs['Secret Draft'])
    })
  })
})
