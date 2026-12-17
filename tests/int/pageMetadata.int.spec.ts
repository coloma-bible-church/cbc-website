// @vitest-environment node
import type { Metadata } from 'next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Media } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'
import { ogImageUrl, pageMetadata } from '@/utilities/pageMetadata'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// The fixed pages' globals and Site settings, as the database would give them: set per test
const globals = vi.hoisted(() => ({ docs: {} as Record<string, unknown> }))
vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  getPayload: async () => ({
    findGlobal: async ({ slug }: { slug: string }) => globals.docs[slug] ?? {},
  }),
}))
vi.mock('@payload-config', () => ({ default: {} }))

const SITE = getServerSideURL()

// A photo from Media, with the size made for shared links
const photo = (url: string, og?: string): Media => ({
  id: 4,
  alt: '',
  url,
  sizes: og ? { og: { url: og, width: 1200, height: 630 } } : {},
  updatedAt: '2026-01-04T12:00:00.000Z',
  createdAt: '2026-01-04T12:00:00.000Z',
})

// Shared links' pictures, from Open Graph's tags
const ogImages = (metadata: Metadata) =>
  (metadata.openGraph?.images as { url: string }[]).map(({ url }) => url)

describe('a page’s metadata', () => {
  it('ends its title with the church’s name, in the tab and in shared links', () => {
    const metadata = pageMetadata({
      title: 'About Us',
      description: 'Who we are.',
      path: '/about',
    })
    expect(metadata).toMatchObject({
      title: 'About Us | Coloma Bible Church',
      description: 'Who we are.',
      alternates: { canonical: '/about' },
      openGraph: {
        title: 'About Us | Coloma Bible Church',
        description: 'Who we are.',
        url: '/about',
        siteName: 'Coloma Bible Church',
      },
    })
    expect(metadata.robots).toBeUndefined()
  })

  it('is the church’s name alone without a title of its own', () => {
    expect(pageMetadata({ title: null, path: '/' })).toMatchObject({
      title: 'Coloma Bible Church',
      openGraph: { title: 'Coloma Bible Church' },
    })
  })

  it('keeps a page out of search engines when asked, while they follow its links', () => {
    expect(pageMetadata({ title: 'Search', path: '/search', noindex: true })).toMatchObject({
      robots: { index: false, follow: true },
    })
  })

  it('shares the size of a photo made for shared links, at the site’s full address', () => {
    const image = photo('/api/media/file/lake.jpg', '/api/media/file/lake-1200x630.jpg')
    expect(ogImages(pageMetadata({ title: 'Resources', path: '/resources', image }))).toEqual([
      `${SITE}/api/media/file/lake-1200x630.jpg`,
    ])
    // A photo without that size is shared as it is, and a full address is kept as it is
    expect(ogImageUrl(photo('/api/media/file/lake.jpg'))).toBe(`${SITE}/api/media/file/lake.jpg`)
    expect(ogImageUrl(photo('https://cdn.example.com/lake.jpg'))).toBe(
      'https://cdn.example.com/lake.jpg',
    )
  })

  it('shares the site’s own picture when the page has none, or only its id', () => {
    expect(ogImageUrl()).toBe(`${SITE}/og-image.png`)
    expect(ogImageUrl(null)).toBe(`${SITE}/og-image.png`)
    expect(ogImageUrl(4)).toBe(`${SITE}/og-image.png`)
    expect(ogImages(pageMetadata({ title: 'Contact Us', path: '/contact' }))).toEqual([
      `${SITE}/og-image.png`,
    ])
  })
})

describe('the fixed pages’ metadata', () => {
  // Each page's generateMetadata, by its address
  let routes: Record<string, () => Promise<Metadata>>

  // Each route brings its page's components, which take a while to load the first time
  beforeAll(async () => {
    const sermons = (await import('@/app/(frontend)/sermons/page')).generateMetadata
    routes = {
      '/': (await import('@/app/(frontend)/page')).generateMetadata,
      '/about': (await import('@/app/(frontend)/about/page')).generateMetadata,
      // The list's first page, without a search
      '/sermons': () => sermons({ searchParams: Promise.resolve({}) }),
      '/contact': (await import('@/app/(frontend)/contact/page')).generateMetadata,
      '/resources': (await import('@/app/(frontend)/resources/page')).generateMetadata,
    }
  })

  beforeEach(() => {
    globals.docs = {}
  })

  it('titles each page the one way, with its own address and the site’s picture', async () => {
    const pages: Record<string, Metadata> = {}
    for (const [path, generateMetadata] of Object.entries(routes)) {
      pages[path] = await generateMetadata()
    }
    expect(Object.values(pages).map(({ title }) => title)).toEqual([
      'Coloma Bible Church',
      'About Us | Coloma Bible Church',
      'Sermons | Coloma Bible Church',
      'Contact Us | Coloma Bible Church',
      'Resources | Coloma Bible Church',
    ])
    for (const [path, metadata] of Object.entries(pages)) {
      expect(metadata.alternates?.canonical).toBe(path)
      expect(metadata.openGraph).toMatchObject({ title: metadata.title, url: path })
      // Never published, each page has its standard sentence
      expect(metadata.description).toBeTruthy()
      expect(ogImages(metadata)).toEqual([`${SITE}/og-image.png`])
    }
  })

  it('use the description and picture an editor chose for search engines and sharing', async () => {
    const meta = {
      description: '  Coffee, then worship.  ',
      image: photo('/api/media/file/lake.jpg', '/api/media/file/lake-1200x630.jpg'),
    }
    const saved = { updatedAt: '2026-01-04T12:00:00.000Z', meta }
    globals.docs = {
      'home-page': saved,
      'about-page': saved,
      'sermons-page': saved,
      'contact-page': saved,
      'resources-page': saved,
    }
    for (const generateMetadata of Object.values(routes)) {
      const metadata = await generateMetadata()
      expect(metadata.description).toBe('Coffee, then worship.')
      expect(metadata.openGraph?.description).toBe('Coffee, then worship.')
      expect(ogImages(metadata)).toEqual([`${SITE}/api/media/file/lake-1200x630.jpg`])
    }
  })
})
