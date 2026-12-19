import type { Metadata } from 'next'

import { getChurchServices } from '@/AboutPage/churchServices'
import { Home } from '@/HomePage/Component'
import { getHomePage, withHomeDefaults } from '@/HomePage/data'
import { homeDescription } from '@/HomePage/structuredData'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { pageMetadata } from '@/utilities/pageMetadata'

// Only a full build (pnpm build) uses this, to make the page again hourly. The deploy's build
// (build:ci) is compile-only and prerenders nothing, so each visit makes the page; what's cached is
// what it reads (src/HomePage/data.ts), refreshed when that changes.
export const revalidate = 3600

export default Home

export async function generateMetadata(): Promise<Metadata> {
  const [home, settings, services] = await Promise.all([
    getHomePage(),
    getCachedGlobal('site-settings', 0)(),
    // The same services as the page's Service Times
    getChurchServices(),
  ])
  const { meta } = withHomeDefaults(home)
  return pageMetadata({
    // The church's name alone, without the "| Coloma Bible Church" other pages end with
    title: null,
    description: meta?.description?.trim() || homeDescription(settings, services),
    path: '/',
    image: meta?.image,
  })
}
