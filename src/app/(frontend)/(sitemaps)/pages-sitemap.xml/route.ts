import { getServerSideSitemap } from 'next-sitemap'

import { getPublishedPages } from '@/collections/Pages/queries'
import { eventsSitemapPaths } from '@/events/month'

/**
 * The site's own pages, the published pages in Pages (cached until one is published), then the
 * events months and years
 */
export async function GET() {
  const SITE_URL =
    process.env.NEXT_PUBLIC_SERVER_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    'https://example.com'
  const now = new Date()
  const dateFallback = now.toISOString()

  const builtIn = ['/', '/about', '/resources', '/contact', '/search', '/bulletins', '/events']
  const pages = await getPublishedPages()
  // This month's and the next few, and this year's and next year's: worked out on each request,
  // since the pages' list is kept until a page changes
  const events = eventsSitemapPaths(now)

  return getServerSideSitemap([
    ...builtIn.map((path) => ({ loc: `${SITE_URL}${path}`, lastmod: dateFallback })),
    ...pages.map(({ slug, updatedAt }) => ({
      loc: `${SITE_URL}/${slug}`,
      lastmod: updatedAt || dateFallback,
    })),
    ...events.map((path) => ({ loc: `${SITE_URL}${path}`, lastmod: dateFallback })),
  ])
}
