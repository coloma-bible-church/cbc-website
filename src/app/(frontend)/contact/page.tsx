import type { Metadata } from 'next'

import { Contact } from '@/ContactPage/Component'
import { getContactPage, withContactDefaults } from '@/ContactPage/data'
import { CONTACT_DESCRIPTION } from '@/ContactPage/defaults'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'

// Each part of the page is cached and refreshed when it changes (src/ContactPage/data.ts); this
// is only the safety net
export const revalidate = 3600

export default Contact

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = withContactDefaults(await getContactPage())
  const description = meta?.description?.trim() || CONTACT_DESCRIPTION
  const picture = typeof meta?.image === 'object' ? meta.image : undefined
  const imagePath = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  const imageUrl = /^https?:\/\//.test(imagePath) ? imagePath : `${getServerSideURL()}${imagePath}`

  return {
    title: 'Contact Us | Coloma Bible Church',
    description,
    alternates: { canonical: '/contact' },
    openGraph: mergeOpenGraph({
      title: 'Contact Us | Coloma Bible Church',
      description,
      url: '/contact',
      images: [{ url: imageUrl }],
    }),
  }
}
