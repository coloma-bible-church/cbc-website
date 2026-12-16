import type { Metadata } from 'next'

import { About } from '@/AboutPage/Component'
import { getAboutPage, withAboutDefaults } from '@/AboutPage/data'
import { ABOUT_DESCRIPTION } from '@/AboutPage/defaults'
import { pageMetadata } from '@/utilities/pageMetadata'

// The page's global is cached and refreshed when it changes (src/AboutPage/data.ts); this is only
// the safety net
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
