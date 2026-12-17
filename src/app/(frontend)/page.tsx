import type { Metadata } from 'next'

import { Home } from '@/HomePage/Component'
import { getHomePage, withHomeDefaults } from '@/HomePage/data'
import { homeDescription } from '@/HomePage/structuredData'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { pageMetadata } from '@/utilities/pageMetadata'

// Each part of the page is cached and refreshed when it changes (src/HomePage/data.ts); this is
// only the safety net
export const revalidate = 3600

export default Home

export async function generateMetadata(): Promise<Metadata> {
  const [home, settings] = await Promise.all([getHomePage(), getCachedGlobal('site-settings', 0)()])
  const { meta } = withHomeDefaults(home)
  return pageMetadata({
    // The church's name alone, without the "| Coloma Bible Church" other pages end with
    title: null,
    description: meta?.description?.trim() || homeDescription(settings),
    path: '/',
    image: meta?.image,
  })
}
