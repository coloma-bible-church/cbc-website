// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { STAGING_EMAIL_NOTE } from '@/email/adapter'
import { PASSWORD_RESET_SUBJECT } from '@/email/passwordReset'
import { messageEmail } from '@/messages/email'
import { getServerSideURL } from '@/utilities/getURL'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/**
 * The staging site as it runs on App Service, with a managed identity, sending through Microsoft
 * 365 (stood in for here): its accounts sign in after asking for a password reset, which is the
 * only email it sends (docs/OPERATIONS.md, "Staging").
 */
let payload: Payload
let stop: () => Promise<void>
type Sent = { subject: string; body: { content: string }; toRecipients: unknown[] }
const sent: Sent[] = []

beforeAll(async () => {
  vi.stubEnv('SITE_ENVIRONMENT', 'staging')
  vi.stubEnv('IDENTITY_ENDPOINT', 'http://identity.local/msi/token')
  vi.stubEnv('IDENTITY_HEADER', 'identity-header-value')
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      if (url.startsWith('http://identity.local/')) {
        return Response.json({ access_token: 'token', expires_on: Date.now() / 1000 + 3600 })
      }
      if (url === 'https://graph.microsoft.com/v1.0/users/no-reply%40colomabible.org/sendMail') {
        sent.push(JSON.parse(String(init?.body)).message)
        return new Response(null, { status: 202 })
      }
      throw new Error(`Unexpected request to ${url}`)
    }),
  )
  ;({ payload, stop } = await startTestPayload('stagingEmail'))
  // An account as a refresh leaves it: kept, but with no password anyone knows
  await payload.create({
    collection: 'users',
    data: { email: 'ed@example.test', name: 'Ed Editor', password: 'nobody-knows-this-1' },
  })
})

afterAll(async () => {
  await stop?.()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  sent.length = 0
})

describe('email from the staging site', () => {
  it('sends a password reset, marked as the test copy’s, whose link sets a password there', async () => {
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email: 'ed@example.test' },
    })
    expect(token).toEqual(expect.any(String))
    expect(sent).toHaveLength(1)
    const [email] = sent
    expect(email.subject).toBe(`Staging site: ${PASSWORD_RESET_SUBJECT}`)
    expect(email.toRecipients).toEqual([{ emailAddress: { address: 'ed@example.test' } }])
    expect(email.body.content.startsWith(STAGING_EMAIL_NOTE)).toBe(true)
    expect(email.body.content).toContain(`${getServerSideURL()}/admin/reset/${token}`)

    await payload.resetPassword({
      collection: 'users',
      data: { token: token as string, password: 'chosen-on-staging-1' },
      overrideAccess: true,
    })
    const { user } = await payload.login({
      collection: 'users',
      data: { email: 'ed@example.test', password: 'chosen-on-staging-1' },
    })
    expect(user?.name).toBe('Ed Editor')
  })

  it('sends nothing for an unknown address, as on the live site', async () => {
    expect(
      await payload.forgotPassword({ collection: 'users', data: { email: 'nobody@example.test' } }),
    ).toBeNull()
    expect(sent).toEqual([])
  })

  it('sends nothing else, such as a Contact page message', async () => {
    const info = vi.spyOn(payload.logger, 'info')
    const message = { name: 'Ann Lee', email: 'ann@example.test', phone: '', message: 'Hello' }
    await payload.sendEmail({
      to: 'office@example.test',
      replyTo: { name: message.name, address: message.email },
      ...messageEmail(message, `${getServerSideURL()}/admin/collections/messages/1`),
    })
    expect(sent).toEqual([])
    expect(info).toHaveBeenCalledWith(
      'Email not sent: the staging site sends only password-reset emails (to 1 address, subject "Website message from Ann Lee")',
    )
  })
})
