import type { PayloadEmailAdapter } from 'payload'

import { hasManagedIdentity } from '@/utilities/managedIdentity'
import { isStaging } from '@/utilities/siteEnvironment'
import { EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME, EMAIL_REPLY_TO } from '@/utilities/email'

import { microsoftGraphAdapter } from './microsoftGraphAdapter'

/**
 * Sends nothing, and says so in the log with where it would have gone. The staging site's
 * password-reset and form emails end here: its accounts are test accounts, and its forms' recipients
 * are placeholders, but nothing from a test copy should ever reach anyone.
 */
export const stagingEmailAdapter: PayloadEmailAdapter = ({ payload }) => ({
  name: 'staging-no-email',
  defaultFromAddress: EMAIL_FROM_ADDRESS,
  defaultFromName: EMAIL_FROM_NAME,
  sendEmail: async (message) => {
    const to = [message.to].flat().filter(Boolean).length
    payload.logger.info(
      `Email not sent: the staging site sends no email (to ${to} address${to === 1 ? '' : 'es'}, ` +
        `subject "${message.subject ?? ''}")`,
    )
  },
})

/**
 * How the site sends email. On App Service, through Microsoft 365 with the web app's managed
 * identity (docs/OPERATIONS.md, "Email"); never on the staging site, which has no identity either.
 * Elsewhere (local development, the tests), none: Payload then writes each email's address and
 * subject to the log.
 */
export function emailAdapter(): PayloadEmailAdapter | undefined {
  if (isStaging()) return stagingEmailAdapter
  if (!hasManagedIdentity()) return undefined
  return microsoftGraphAdapter({
    defaultFromAddress: EMAIL_FROM_ADDRESS,
    defaultFromName: EMAIL_FROM_NAME,
    defaultReplyTo: EMAIL_REPLY_TO,
  })
}
