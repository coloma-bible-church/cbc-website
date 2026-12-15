import type { Metadata } from 'next'

import { Contact } from '@/ContactPage/Component'
import { getContactPage, withContactDefaults } from '@/ContactPage/data'
import { CONTACT_DESCRIPTION } from '@/ContactPage/defaults'
import { resultFromQuery } from '@/messages/form'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'

type Args = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/**
 * Made for each visit: the form carries the time it was made, and says how sending went when a
 * browser without JavaScript comes back (?sent=1 or ?error=…). Each part of the page's content is
 * cached and refreshed when it changes (src/ContactPage/data.ts).
 */
export default async function ContactRoute({ searchParams }: Args) {
  return <Contact result={resultFromQuery(await searchParams)} />
}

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
