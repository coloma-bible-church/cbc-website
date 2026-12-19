import React from 'react'

import { calendarConfigured } from '@/google/config'
import {
  isStaging,
  STAGING_NOTICE,
  STAGING_SWITCHED_OFF,
  STAGING_SWITCHED_OFF_BUT_CALENDAR,
} from '@/utilities/siteEnvironment'

import './index.scss'

/**
 * Above every admin page once signed in (admin.components.header in src/payload.config.ts), on the
 * staging site only: what this copy is, and what's switched off on it. Elsewhere, nothing.
 */
export function AdminStagingBanner() {
  if (!isStaging()) return null
  return (
    <div className="cbc-staging-banner" data-staging-banner role="note">
      <strong>Staging site.</strong> {STAGING_NOTICE}{' '}
      {calendarConfigured() ? STAGING_SWITCHED_OFF_BUT_CALENDAR : STAGING_SWITCHED_OFF}
    </div>
  )
}
