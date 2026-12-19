import React from 'react'

import { isStaging, STAGING_NOTICE } from '@/utilities/siteEnvironment'

/**
 * On the staging site only (src/utilities/siteEnvironment.ts): a yellow band at the top of every
 * page saying it's a test copy, so nobody mistakes it for the church's website. Elsewhere, nothing.
 */
export function StagingBanner() {
  if (!isStaging()) return null
  return (
    <div aria-label="Staging site" role="region">
      <div
        className="bg-[#f6d365] px-4 py-2 text-center font-heading text-sm font-semibold text-navy"
        data-staging-banner
        role="note"
      >
        {STAGING_NOTICE}
      </div>
    </div>
  )
}
