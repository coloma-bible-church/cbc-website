import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import { getPreviewUser } from '@/utilities/drafts'

import { BulletinsBand } from './components/BulletinsBand'
import { HymnsBand } from './components/HymnsBand'
import { ResourcesHero } from './components/ResourcesHero'
import { getResourcesContent } from './data'
import { RESOURCES_PHOTOS } from './images'

/**
 * The Resources page: the photo and heading, the three newest hymns and the three newest
 * bulletins. The hero comes first, as the header's see-through bar needs.
 */
export async function Resources() {
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config: configPromise })
  const previewUser = await getPreviewUser(payload)
  const content = await getResourcesContent({ previewUser, photos: RESOURCES_PHOTOS })

  return (
    <>
      <ResourcesHero hero={content.hero} />
      <HymnsBand content={content.hymns} />
      <BulletinsBand content={content.bulletins} />
      {draft && <LivePreviewListener />}
    </>
  )
}
