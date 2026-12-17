import type { Metadata } from 'next'

import { Contact } from '@/ContactPage/Component'
import { getContactPage, withContactDefaults } from '@/ContactPage/data'
import { CONTACT_DESCRIPTION } from '@/ContactPage/defaults'
import { resultFromQuery } from '@/messages/form'
import { pageMetadata } from '@/utilities/pageMetadata'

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
  return pageMetadata({
    title: 'Contact Us',
    description: meta?.description?.trim() || CONTACT_DESCRIPTION,
    path: '/contact',
    image: meta?.image,
  })
}
