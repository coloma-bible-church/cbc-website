import { getServerSideSitemap } from 'next-sitemap'

import { getPublishedPages } from '@/collections/Pages/queries'

/** The site's own pages, then the published pages in Pages (cached until one is published) */
export async function GET() {
  const SITE_URL =
    process.env.NEXT_PUBLIC_SERVER_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    'https://example.com'
  const dateFallback = new Date().toISOString()

  const builtIn = ['/', '/about', '/resources', '/contact', '/search', '/bulletins', '/events']
  const pages = await getPublishedPages()

  return getServerSideSitemap([
    ...builtIn.map((path) => ({ loc: `${SITE_URL}${path}`, lastmod: dateFallback })),
    ...pages.map(({ slug, updatedAt }) => ({
      loc: `${SITE_URL}/${slug}`,
      lastmod: updatedAt || dateFallback,
    })),
  ])
}
