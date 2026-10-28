import { getServerSideSitemap } from 'next-sitemap'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import { SERMONS_TAG } from '@/collections/Sermons/hooks/revalidateSermon'
import { sermonPath } from '@/sermons/urls'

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

    return sitemap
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
