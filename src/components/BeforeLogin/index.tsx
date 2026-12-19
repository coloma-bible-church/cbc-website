import React from 'react'

import { isStaging, STAGING_NOTICE, STAGING_SIGN_IN } from '@/utilities/siteEnvironment'

import '../StagingBanner/index.scss'
import './index.scss'

const BeforeLogin: React.FC = () => {
  return (
    <div>
      {/* The sign-in page's heading, which Payload doesn't give it */}
      <h1 className="cbc-sign-in-heading">
        <b>Coloma Bible Church website</b>
        {' — sign in to update sermons, pages and the church’s details.'}
      </h1>
      {/* The staging site's accounts are the live site's, without their passwords
          (docs/OPERATIONS.md, "Staging") */}
      {isStaging() && (
        <p className="cbc-staging-banner" data-staging-banner role="note">
          <strong>Staging site.</strong> {STAGING_NOTICE} {STAGING_SIGN_IN}
        </p>
      )}
    </div>
  )
}

export default BeforeLogin
