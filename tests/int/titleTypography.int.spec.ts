// @vitest-environment node
import type { Payload } from 'payload'
import type { ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { kebab, sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))
// Pages render here without a request or Next.js' router, and without Payload's admin styles for
// a sermon's outline (none here) and the live preview
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: false }),
  headers: async () => new Headers(),
}))
vi.mock('@/components/RichText', () => ({ default: () => null }))
vi.mock('@/components/LivePreviewListener', () => ({ LivePreviewListener: () => null }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ prefetch: () => {}, push: () => {} }),
}))

/** A page's HTML, once its async components have finished */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return new Response(prelude).text()
}

const params = <T>(value: T) => ({ params: Promise.resolve(value) })
const pageArgs = <T>(value: T, search: Record<string, string> = {}) => ({
  ...params(value),
  searchParams: Promise.resolve(search),
})

// Straight apostrophes and quotes as HTML gives them: none should be left in what visitors see
const STRAIGHT = /God&#x27;s|O&#x27;Brien|&#x27;Tis|&quot;Finished/

describe('titles and names on the site', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const slugs: Record<string, string> = {}
  const ids: Record<string, number> = {}
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('title-typography'))
    // As the old site's sermons have them: some straight, some curly
    const dan = await payload.create({
      collection: 'speakers',
      data: {
        name: "Dan O'Brien",
        slug: kebab("Dan O'Brien"),
        role: "Men's Pastor",
        bio: `Dan "loves" God's word.`,
      },
      context,
    })
    const promises = await payload.create({
      collection: 'series',
      data: {
        title: "God's Promises",
        slug: kebab("God's Promises"),
        description: `What God "has said."`,
      },
      context,
    })
    slugs.dan = dan.slug
    slugs.promises = promises.slug

    const sermon = async (key: string, title: string, date: string, description?: string) => {
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          title,
          description,
          slug: sermonSlug(date, title),
          date,
          service: 'morning',
          speaker: dan.id,
          series: promises.id,
          passages: [{ book: 'John', startChapter: 3 }],
          _status: 'published',
        },
        context,
      })
      slugs[key] = doc.slug
      ids[key] = doc.id
    }
    await sermon('straight', "God's Love", '2024-03-10T15:00:00.000Z')
    await sermon('curly', 'God’s Love', '2023-04-09T15:00:00.000Z')
    await sermon('tis', `'Tis "Finished"`, '2025-01-05T16:00:00.000Z', `Christ's "last words."`)
    const bare = await payload.create({
      collection: 'sermons',
      data: {
        title: 'Bare',
        slug: sermonSlug('2022-05-01T15:00:00.000Z', 'Bare'),
        date: '2022-05-01T15:00:00.000Z',
        service: 'other',
        speaker: dan.id,
        _status: 'published',
      },
      context,
    })
    slugs.bare = bare.slug
  }, 180_000)

  afterAll(async () => {
    await stop?.()
  })

  it('look the same on a sermon’s page, whichever way they were typed', async () => {
    const { default: SermonPage } = await import('@/app/(frontend)/sermons/[slug]/page')
    for (const key of ['straight', 'curly']) {
      const markup = await html(SermonPage(params({ slug: slugs[key] })))
      expect(markup).toMatch(/<h1[^>]*>God’s Love<\/h1>/)
      expect(markup).toContain('Dan O’Brien')
      expect(markup).toContain('God’s Promises')
      expect(markup).not.toMatch(STRAIGHT)
    }
    expect(await html(SermonPage(params({ slug: slugs.tis })))).toMatch(
      /<h1[^>]*>’Tis “Finished”<\/h1>/,
    )
  })

  it('curl the quotes in a sermon’s description, on its page and in its shared link', async () => {
    const page = await import('@/app/(frontend)/sermons/[slug]/page')
    expect(await html(page.default(params({ slug: slugs.tis })))).toContain(
      'Christ’s “last words.”',
    )
    expect((await page.generateMetadata(params({ slug: slugs.tis }))).description).toBe(
      'Christ’s “last words.”',
    )
  })

  it('give a sermon’s date once, its service in a row of its own, and no empty list', async () => {
    const { default: SermonPage } = await import('@/app/(frontend)/sermons/[slug]/page')
    const full = await html(SermonPage(params({ slug: slugs.straight })))
    expect(full).not.toContain('Preached')
    expect(full).toMatch(/<dt[^>]*>Service<\/dt><dd><a[^>]*href="\/sermons\/services\/morning"/)
    expect(full.match(/March 10, 2024/g)).toHaveLength(1)
    expect(await html(SermonPage(params({ slug: slugs.bare })))).not.toContain('<dl')
  })

  it('look the same in a sermon’s title and shared link, which tell apart two that do', async () => {
    const { generateMetadata } = await import('@/app/(frontend)/sermons/[slug]/page')
    const metadata = async (key: string) => generateMetadata(params({ slug: slugs[key] }))
    // Stored as typed, shown alike, so each title has its date
    expect(await metadata('straight')).toMatchObject({
      title: 'God’s Love, March 10, 2024 | Coloma Bible Church',
      description: 'Dan O’Brien · March 10, 2024 · John 3',
      openGraph: { title: 'God’s Love, March 10, 2024 | Coloma Bible Church' },
    })
    expect((await metadata('curly')).title).toBe('God’s Love, April 9, 2023 | Coloma Bible Church')
    expect((await metadata('tis')).title).toBe('’Tis “Finished” | Coloma Bible Church')
  })

  it('look the same in the sermon list, its filters and the site search', async () => {
    const { default: SermonsPage } = await import('@/app/(frontend)/sermons/page')
    const list = await html(SermonsPage({ searchParams: Promise.resolve({}) }))
    expect(list).toContain('’Tis “Finished”')
    expect(list).toContain('God’s Love')
    expect(list).toMatch(/<option value="[^"]*">God’s Promises<\/option>/)
    expect(list).toMatch(/<option value="[^"]*">Dan O’Brien<\/option>/)
    expect(list).not.toMatch(STRAIGHT)

    const { default: SearchPage } = await import('@/app/(frontend)/search/page')
    const search = await html(SearchPage({ searchParams: Promise.resolve({ q: 'god' }) }))
    expect(search).toContain('God’s Love')
    expect(search).toMatch(/<h3[^>]*><a[^>]*>God’s Promises<\/a><\/h3>/)
    expect(search).not.toMatch(STRAIGHT)
  })

  it('look the same on a series’ and a speaker’s pages, and the lists of them', async () => {
    const series = await import('@/app/(frontend)/sermons/series/[slug]/page')
    const markup = await html(series.default(pageArgs({ slug: slugs.promises })))
    expect(markup).toMatch(/<h1[^>]*>God’s Promises<\/h1>/)
    expect(markup).not.toMatch(STRAIGHT)
    expect((await series.generateMetadata(pageArgs({ slug: slugs.promises }))).title).toBe(
      'Sermon series: God’s Promises | Coloma Bible Church',
    )

    expect(markup).toContain('What God “has said.”')

    const speaker = await import('@/app/(frontend)/sermons/speakers/[slug]/page')
    const bio = await html(speaker.default(pageArgs({ slug: slugs.dan })))
    expect(bio).toContain('Men’s Pastor')
    expect(bio).toContain('Dan “loves” God’s word.')
    expect(await speaker.generateMetadata(pageArgs({ slug: slugs.dan }))).toMatchObject({
      title: 'Speaker: Dan O’Brien | Coloma Bible Church',
      description: 'Dan “loves” God’s word.',
    })

    const { default: SeriesList } = await import('@/app/(frontend)/sermons/series/page')
    expect(await html(SeriesList())).toMatch(/<a[^>]*>God’s Promises<\/a>/)
    const { default: SpeakerList } = await import('@/app/(frontend)/sermons/speakers/page')
    expect(await html(SpeakerList())).toMatch(/<a[^>]*>Dan O’Brien<\/a>/)
  })

  it('stay as they were typed, for editors', async () => {
    const stored = await payload.findByID({ collection: 'sermons', id: ids.straight, depth: 1 })
    expect(stored.title).toBe("God's Love")
    expect(stored.speaker).toMatchObject({ name: "Dan O'Brien" })
    expect(stored.series).toMatchObject({ title: "God's Promises" })
  })
})
