import type { PayloadEmailAdapter, SendEmailOptions } from 'payload'

import { hasManagedIdentity } from '@/utilities/managedIdentity'
import { isStaging } from '@/utilities/siteEnvironment'
import { EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME, EMAIL_REPLY_TO } from '@/utilities/email'

import { microsoftGraphAdapter } from './microsoftGraphAdapter'
import { isPasswordReset } from './passwordReset'

/**
 * What the staging site's password-reset emails say first, above the link. A branch being tried
 * out there sees the password typed, so it asks for one that isn't the real website's.
 */
export const STAGING_EMAIL_NOTE =
  '<p><strong>This email is from the staging site, a test copy of the Coloma Bible Church ' +
  'website.</strong> The link below sets your password on the test copy only: your password on ' +
  'the real website stays as it is. Please choose a different password from your real one.</p>'

/**
 * A reset email as the staging site sends it: its subject says so first, and the note comes before
 * the link. Not "[Staging] …": mail apps leave a word in brackets out when they group emails by
 * subject, so the live site's resets would show in one conversation under the staging site's.
 */
export function asStagingEmail(message: SendEmailOptions): SendEmailOptions {
  return {
    ...message,
    subject: `Staging site: ${message.subject}`,
    html: `${STAGING_EMAIL_NOTE}${message.html}`,
  }
}

/**
 * The staging site's email (docs/OPERATIONS.md, "Staging"): password resets and nothing else. Its
 * accounts are the live site's, copied without their passwords, so each person signs in there by
 * asking it for a reset, which goes to their own address through `send` (Microsoft 365, as on the
 * live site), marked as the test copy's. Every other email (a form's, a Contact page message) goes
 * nowhere, and the log says so with where it would have gone: nothing else from a test copy should
 * ever reach anyone. Without `send` (no managed identity), resets go nowhere too.
 */
export const stagingEmailAdapter =
  (send?: PayloadEmailAdapter): PayloadEmailAdapter =>
  (args) => {
    const sender = send?.(args)
    return {
      name: 'staging-resets-only',
      defaultFromAddress: EMAIL_FROM_ADDRESS,
      defaultFromName: EMAIL_FROM_NAME,
      sendEmail: async (message) => {
        const reset = isPasswordReset(message)
        if (reset && sender) return sender.sendEmail(asStagingEmail(message))

        const to = [message.to].flat().filter(Boolean).length
        args.payload.logger.info(
          `Email not sent: ${
            reset
              ? 'the staging site has no managed identity to send it with'
              : 'the staging site sends only password-reset emails'
          } (to ${to} address${to === 1 ? '' : 'es'}, subject "${message.subject ?? ''}")`,
        )
      },
    }
  }

const microsoft365 = () =>
  microsoftGraphAdapter({
    defaultFromAddress: EMAIL_FROM_ADDRESS,
    defaultFromName: EMAIL_FROM_NAME,
    defaultReplyTo: EMAIL_REPLY_TO,
  })

/**
 * How the site sends email. On App Service, through Microsoft 365 with the web app's managed
 * identity (docs/OPERATIONS.md, "Email"); on the staging site, only password resets that way.
 * Elsewhere (local development, the tests), none: Payload then writes each email's address and
 * subject to the log.
 */
export function emailAdapter(): PayloadEmailAdapter | undefined {
  if (isStaging()) return stagingEmailAdapter(hasManagedIdentity() ? microsoft365() : undefined)
  if (!hasManagedIdentity()) return undefined
  return microsoft365()
}
