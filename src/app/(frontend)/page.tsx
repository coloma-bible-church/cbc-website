import type { Metadata } from 'next'

import { Home } from '@/HomePage/Component'
import { getHomePage, withHomeDefaults } from '@/HomePage/data'
import { homeDescription } from '@/HomePage/structuredData'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { SITE_NAME } from '@/utilities/siteName'

// Each part of the page is cached and refreshed when it changes (src/HomePage/data.ts); this is
// only the safety net
export const revalidate = 3600

export default Home

export async function generateMetadata(): Promise<Metadata> {
  const [home, settings] = await Promise.all([getHomePage(), getCachedGlobal('site-settings', 0)()])
  const { meta } = withHomeDefaults(home)
  const description = meta?.description?.trim() || homeDescription(settings)
  const picture = typeof meta?.image === 'object' ? meta.image : undefined
  const imagePath = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  const imageUrl = /^https?:\/\//.test(imagePath) ? imagePath : `${getServerSideURL()}${imagePath}`

  return {
    // The church's name alone, without the "| Coloma Bible Church" other pages end with
    title: { absolute: SITE_NAME },
    description,
    alternates: { canonical: '/' },
    openGraph: mergeOpenGraph({
      title: SITE_NAME,
      description,
      url: '/',
      images: [{ url: imageUrl }],
    }),
  }
}
