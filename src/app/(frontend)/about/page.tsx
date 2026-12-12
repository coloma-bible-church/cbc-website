import type { Metadata } from 'next'

import { About } from '@/AboutPage/Component'
import { getAboutPage, withAboutDefaults } from '@/AboutPage/data'
import { ABOUT_DESCRIPTION } from '@/AboutPage/defaults'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { pageTitle } from '@/utilities/siteName'

// The page's global is cached and refreshed when it changes (src/AboutPage/data.ts); this is only
// the safety net
export const revalidate = 3600

export default About

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = withAboutDefaults(await getAboutPage())
  const description = meta?.description?.trim() || ABOUT_DESCRIPTION
  const picture = typeof meta?.image === 'object' ? meta.image : undefined
  const imagePath = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  const imageUrl = /^https?:\/\//.test(imagePath) ? imagePath : `${getServerSideURL()}${imagePath}`

  return {
    title: pageTitle('About Us'),
    description,
    alternates: { canonical: '/about' },
    openGraph: mergeOpenGraph({
      title: pageTitle('About Us'),
      description,
      url: '/about',
      images: [{ url: imageUrl }],
    }),
  }
}
