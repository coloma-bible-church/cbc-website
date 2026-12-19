import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import { getPreviewUser } from '@/utilities/drafts'
import { getCachedGlobal } from '@/utilities/getGlobals'

import { BottomPanels } from './components/BottomPanels'
import { CommunityBand } from './components/CommunityBand'
import { HomeHero } from './components/HomeHero'
import { MissionBand } from './components/MissionBand'
import { WhatToExpect } from './components/WhatToExpect'
import { getHomeContent } from './data'
import { HOME_PHOTOS } from './images'
import { churchStructuredData, jsonLd } from './structuredData'

/**
 * The home page: what the Home page global says (an editor's latest draft, in live preview), the
 * About page's services with their times from the church's calendar, and the newest bulletin,
 * sermon and hymns. Photos an editor hasn't chosen are the built-in ones. The hero comes first, as
 * the header's see-through bar needs.
 */
export async function Home() {
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config: configPromise })
  const previewUser = await getPreviewUser(payload)
  const [content, settings] = await Promise.all([
    getHomeContent({ previewUser, photos: HOME_PHOTOS }),
    getCachedGlobal('site-settings', 0)(),
  ])

  return (
    <>
      <HomeHero hero={content.hero} serviceTimes={content.serviceTimes} />
      <MissionBand mission={content.mission} />
      <WhatToExpect content={content.whatToExpect} />
      <CommunityBand content={content.community} />
      <BottomPanels panels={content.panels} />

      {draft && <LivePreviewListener />}
      <script
        dangerouslySetInnerHTML={{ __html: jsonLd(churchStructuredData(settings)) }}
        type="application/ld+json"
      />
    </>
  )
}
