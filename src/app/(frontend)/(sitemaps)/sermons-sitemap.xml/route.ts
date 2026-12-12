import { getServerSideSitemap } from 'next-sitemap'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import { SERMONS_TAG } from '@/collections/Sermons/hooks/revalidateSermon'
import { loadSermonFacets } from '@/sermons/queries'
import { SERVICES } from '@/sermons/services'
import {
  SERIES_LIST_PATH,
  SERVICES_LIST_PATH,
  SPEAKERS_LIST_PATH,
  sermonPath,
  seriesPath,
  servicePath,
  speakerPath,
} from '@/sermons/urls'

const getSermonsSitemap = unstable_cache(
  async () => {
    const payload = await getPayload({ config })
    const SITE_URL =
      process.env.NEXT_PUBLIC_SERVER_URL ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      'https://example.com'

    // No limit: with pagination off, a limit would quietly drop the oldest sermons
    const results = await payload.find({
      collection: 'sermons',
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      where: {
        _status: {
          equals: 'published',
        },
      },
      select: {
        slug: true,
        service: true,
        speaker: true,
        series: true,
        updatedAt: true,
      },
    })

    const dateFallback = new Date().toISOString()

    const sitemap = results.docs
      ? results.docs
          .filter((sermon) => Boolean(sermon?.slug))
          .map((sermon) => ({
            loc: `${SITE_URL}${sermonPath(sermon)}`,
            lastmod: sermon.updatedAt || dateFallback,
          }))
      : []

    // The series and speakers that have published sermons, which is all the facets hold. The page
    // of one without is noindex. Loaded here rather than through the facets' cache, which Next.js
    // skips inside another cached function.
    const facets = await loadSermonFacets(payload)

    // The lists of sermons, each changed when one of its sermons last was. A service, series or
    // speaker without sermons is left out: its page has nothing to find.
    const lastChange = (docs: { updatedAt: string }[]) =>
      docs.reduce((last, doc) => (doc.updatedAt > last ? doc.updatedAt : last), '')
    const lists = [
      ...['/sermons', SERIES_LIST_PATH, SPEAKERS_LIST_PATH, SERVICES_LIST_PATH].map((path) => ({
        path,
        docs: results.docs,
      })),
      ...SERVICES.map(({ value }) => ({
        path: servicePath(value),
        docs: results.docs.filter((sermon) => sermon.service === value),
      })),
      // Compared as strings, as the facets' tallies are, so the id's type doesn't matter
      ...facets.series.map((series) => ({
        path: seriesPath(series),
        docs: results.docs.filter((sermon) => String(sermon.series) === String(series.id)),
      })),
      ...facets.speakers.map((speaker) => ({
        path: speakerPath(speaker),
        docs: results.docs.filter((sermon) => String(sermon.speaker) === String(speaker.id)),
      })),
    ]
    const listSitemap = lists
      .filter(({ docs }) => docs.length > 0)
      .map(({ path, docs }) => ({
        loc: `${SITE_URL}${path}`,
        lastmod: lastChange(docs) || dateFallback,
      }))

    return [...listSitemap, ...sitemap]
  },
  ['sermons-sitemap'],
  {
    tags: [SERMONS_TAG],
    // Changes clear it by tag; this catches any that don't, such as the importer's
    revalidate: 3600,
  },
)

export async function GET() {
  const sitemap = await getSermonsSitemap()

  return getServerSideSitemap(sitemap)
}
