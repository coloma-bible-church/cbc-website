import { getServerSideSitemap } from 'next-sitemap'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import { findBulletinList } from '@/bulletins/queries'
import { BULLETIN_PATH, BULLETINS_PATH, bulletinPath } from '@/bulletins/urls'
import { BULLETINS_TAG } from '@/collections/Bulletins/hooks/revalidateBulletin'

const getBulletinsSitemap = unstable_cache(
  async () => {
    const payload = await getPayload({ config })
    const SITE_URL =
      process.env.NEXT_PUBLIC_SERVER_URL ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      'https://example.com'

    // Published only, the latest first
    const bulletins = await findBulletinList(payload)
    // Until one is published, the pages have nothing to find
    if (!bulletins.length) return []

    const lastChange = bulletins.reduce(
      (last, { updatedAt }) => (updatedAt > last ? updatedAt : last),
      '',
    )
    return [
      // The latest bulletin's address changed when that bulletin last did
      { loc: `${SITE_URL}${BULLETIN_PATH}`, lastmod: bulletins[0].updatedAt },
      { loc: `${SITE_URL}${BULLETINS_PATH}`, lastmod: lastChange },
      ...bulletins.map((bulletin) => ({
        loc: `${SITE_URL}${bulletinPath(bulletin)}`,
        lastmod: bulletin.updatedAt,
      })),
    ]
  },
  ['bulletins-sitemap'],
  {
    tags: [BULLETINS_TAG],
    // Changes clear it by tag; this catches any made outside the site, which can't clear it
    revalidate: 3600,
  },
)

export async function GET() {
  const sitemap = await getBulletinsSitemap()

  return getServerSideSitemap(sitemap)
}
