import { getServerSideSitemap } from 'next-sitemap'

import { getPublishedPages } from '@/collections/Pages/queries'
import { eventsSitemapPaths } from '@/events/month'
import { getServerSideURL } from '@/utilities/getURL'

/**
 * The site's own pages, the published pages in Pages (cached until one is published), then the
 * events months and years. Only Pages say when they last changed (lastmod). The site's own pages
 * and the events pages are made from things that change on their own (sermons, bulletins, hymns,
 * the calendar, Site settings), which no one date covers, so they give none: not the time of the
 * request, which would tell search engines they all changed just now.
 */
export async function GET() {
  const SITE_URL = getServerSideURL()

  const builtIn = ['/', '/about', '/resources', '/contact', '/search', '/bulletins', '/events']
  const pages = await getPublishedPages()
  // This month's and the next few, and this year's and next year's: worked out on each request,
  // since the pages' list is kept until a page changes
  const events = eventsSitemapPaths(new Date())

  return getServerSideSitemap([
    ...builtIn.map((path) => ({ loc: `${SITE_URL}${path}` })),
    ...pages.map(({ slug, updatedAt }) => ({ loc: `${SITE_URL}/${slug}`, lastmod: updatedAt })),
    ...events.map((path) => ({ loc: `${SITE_URL}${path}` })),
  ])
}
