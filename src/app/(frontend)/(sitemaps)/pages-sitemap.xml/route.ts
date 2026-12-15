import { getServerSideSitemap } from 'next-sitemap'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import { eventsSitemapPaths } from '@/events/month'
import { isBuiltInPageSlug } from '@/utilities/builtInPages'

const getPagesSitemap = unstable_cache(
  async () => {
    const payload = await getPayload({ config })
    const SITE_URL =
      process.env.NEXT_PUBLIC_SERVER_URL ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      'https://example.com'

    const results = await payload.find({
      collection: 'pages',
      overrideAccess: false,
      draft: false,
      depth: 0,
      limit: 1000,
      pagination: false,
      where: {
        _status: {
          equals: 'published',
        },
      },
      select: {
        slug: true,
        updatedAt: true,
      },
    })

    const dateFallback = new Date().toISOString()

    const defaultSitemap = [
      // The home page is its own route, whatever is in Pages
      {
        loc: `${SITE_URL}/`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/about`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/resources`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/contact`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/search`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/bulletins`,
        lastmod: dateFallback,
      },
      {
        loc: `${SITE_URL}/events`,
        lastmod: dateFallback,
      },
    ]

    const sitemap = results.docs
      ? results.docs
          // A page saved before Pages refused the site's own addresses never shows: leave it out
          .filter((page) => Boolean(page?.slug) && !isBuiltInPageSlug(page.slug))
          .map((page) => {
            return {
              loc: `${SITE_URL}/${page?.slug}`,
              lastmod: page.updatedAt || dateFallback,
            }
          })
      : []

    return [...defaultSitemap, ...sitemap]
  },
  ['pages-sitemap'],
  {
    tags: ['pages-sitemap'],
  },
)

export async function GET() {
  const sitemap = await getPagesSitemap()
  // This month's and the next few, and this year's and next year's: worked out on each request,
  // since the list above is kept until a page changes
  const SITE_URL =
    process.env.NEXT_PUBLIC_SERVER_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    'https://example.com'
  const now = new Date()
  const events = eventsSitemapPaths(now).map((path) => ({
    loc: `${SITE_URL}${path}`,
    lastmod: now.toISOString(),
  }))

  return getServerSideSitemap([...sitemap, ...events])
}
