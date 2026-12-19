import type { Metadata } from 'next'

import { About } from '@/AboutPage/Component'
import { getAboutPage, withAboutDefaults } from '@/AboutPage/data'
import { ABOUT_DESCRIPTION } from '@/AboutPage/defaults'
import { pageMetadata } from '@/utilities/pageMetadata'

// Only a full build (pnpm build) uses this, to make the page again hourly. The deploy's build
// (build:ci) is compile-only and prerenders nothing, so each visit makes the page; what's cached is
// what it reads (src/AboutPage/data.ts), refreshed when that changes.
export const revalidate = 3600

export default About

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = withAboutDefaults(await getAboutPage())
  return pageMetadata({
    title: 'About Us',
    description: meta?.description?.trim() || ABOUT_DESCRIPTION,
    path: '/about',
    image: meta?.image,
  })
}
