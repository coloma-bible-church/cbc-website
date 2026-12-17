import React from 'react'

import { isStaging, STAGING_NOTICE } from '@/utilities/siteEnvironment'

import '../StagingBanner/index.scss'

const BeforeLogin: React.FC = () => {
  return (
    <div>
      <p>
        <b>Coloma Bible Church website</b>
        {' — sign in to update sermons, pages and the church’s details.'}
      </p>
      {/* The staging site's accounts are test accounts (docs/OPERATIONS.md, "Staging") */}
      {isStaging() && (
        <p className="cbc-staging-banner" data-staging-banner role="note">
          <strong>Staging site.</strong> {STAGING_NOTICE} Sign in with a staging test account.
        </p>
      )}
    </div>
  )
}

export default BeforeLogin
