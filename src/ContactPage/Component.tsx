import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import type { ResultCode } from '@/messages/form'
import { formToken } from '@/messages/token'
import { getPreviewUser } from '@/utilities/drafts'

import { ContactDetails } from './components/ContactDetails'
import { ContactForm } from './components/ContactForm'
import { ContactHero } from './components/ContactHero'
import { getContactContent } from './data'
import { CONTACT_PHOTOS } from './images'

/**
 * The Contact page: the photo and heading, then the words and the church's facts (from Site
 * settings, and its services as the About page lists them) beside a map, then the form for
 * sending a message. The hero comes first, as the header's see-through bar needs. Made for each
 * visit, as the form carries the time it was made (src/messages/token.ts); the content is read
 * through its caches.
 */
export async function Contact({ result = null }: { result?: ResultCode | null }) {
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config: configPromise })
  const previewUser = await getPreviewUser(payload)
  const content = await getContactContent({ previewUser, photos: CONTACT_PHOTOS })

  return (
    <>
      <ContactHero hero={content.hero} />
      <ContactDetails facts={content.facts} intro={content.intro} note={content.note} />
      <ContactForm result={result} token={formToken(payload.secret)} />
      {draft && <LivePreviewListener />}
    </>
  )
}
