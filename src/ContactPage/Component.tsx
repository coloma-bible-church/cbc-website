import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import { getPreviewUser } from '@/utilities/drafts'

import { ContactDetails } from './components/ContactDetails'
import { ContactHero } from './components/ContactHero'
import { getContactContent } from './data'
import { CONTACT_PHOTOS } from './images'

/**
 * The Contact page: the photo and heading, then the words and the church's facts from Site
 * settings beside a map. The hero comes first, as the header's see-through bar needs.
 */
export async function Contact() {
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config: configPromise })
  const previewUser = await getPreviewUser(payload)
  const content = await getContactContent({ previewUser, photos: CONTACT_PHOTOS })

  return (
    <>
      <ContactHero hero={content.hero} />
      <ContactDetails facts={content.facts} intro={content.intro} note={content.note} />
      {draft && <LivePreviewListener />}
    </>
  )
}
