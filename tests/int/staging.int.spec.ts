// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Payload, SendEmailOptions } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'

import BeforeLogin from '@/components/BeforeLogin'
import { StagingBanner } from '@/components/StagingBanner'
import { AdminStagingBanner } from '@/components/StagingBanner/Admin'
import { emailAdapter, STAGING_EMAIL_NOTE } from '@/email/adapter'
import { PASSWORD_RESET_SUBJECT, passwordResetHTML } from '@/email/passwordReset'
import { getServerSideURL } from '@/utilities/getURL'
import {
  isStaging,
  siteEnvironment,
  STAGING_NOTICE,
  STAGING_SIGN_IN,
  STAGING_SWITCHED_OFF,
  STAGING_SWITCHED_OFF_BUT_CALENDAR,
} from '@/utilities/siteEnvironment'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('siteEnvironment', () => {
  it.each([
    [undefined, 'local'],
    ['', 'local'],
    ['  ', 'local'],
    ['production', 'production'],
    [' Production ', 'production'],
    ['staging', 'staging'],
    ['STAGING', 'staging'],
    // A mistyped name switches the outside services off, not on
    ['stagign', 'staging'],
    ['prod', 'staging'],
  ])('reads SITE_ENVIRONMENT=%j as %s', (value, expected) => {
    vi.stubEnv('SITE_ENVIRONMENT', value)
    expect(siteEnvironment()).toBe(expected)
    expect(isStaging()).toBe(expected === 'staging')
  })
})

/** The adapter as Payload starts it, with a logger that keeps what it's given */
function startAdapter() {
  const adapter = emailAdapter()
  const info = vi.fn()
  return { adapter: adapter?.({ payload: { logger: { info } } as unknown as Payload }), info }
}

// App Service's managed identity, as it appears to the site
const withIdentity = () => {
  vi.stubEnv('IDENTITY_ENDPOINT', 'http://identity.local/msi/token')
  vi.stubEnv('IDENTITY_HEADER', 'identity-header-value')
}

/** Microsoft's side: a token from the managed identity, then Graph taking each email (202) */
function microsoft365() {
  const sent: Array<{ subject: string; body: { content: string }; toRecipients: unknown[] }> = []
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input)
    if (url.startsWith('http://identity.local/')) {
      return Response.json({ access_token: 'token', expires_on: Date.now() / 1000 + 3600 })
    }
    if (url.endsWith('/sendMail')) {
      sent.push(JSON.parse(String(init?.body)).message)
      return new Response(null, { status: 202 })
    }
    throw new Error(`Unexpected request to ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, sent }
}

// As the Users collection makes it and Payload's "Forgot password?" sends it
const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const reset = (): SendEmailOptions => ({
  from: '"Coloma Bible Church" <no-reply@colomabible.org>',
  to: 'ann@example.test',
  subject: PASSWORD_RESET_SUBJECT,
  html: passwordResetHTML(token),
})
const link = `${getServerSideURL()}/admin/reset/${token}`

describe('email', () => {
  it('goes through Microsoft 365 on App Service', () => {
    withIdentity()
    vi.stubEnv('SITE_ENVIRONMENT', 'production')
    expect(startAdapter().adapter?.name).toBe('microsoft-graph')
  })

  it('is left to Payload’s logging without an identity, as on a developer’s computer', () => {
    vi.stubEnv('IDENTITY_ENDPOINT', '')
    vi.stubEnv('SITE_ENVIRONMENT', '')
    expect(emailAdapter()).toBeUndefined()
  })

  it('goes out from the live site as it is, password resets and everything else alike', async () => {
    withIdentity()
    vi.stubEnv('SITE_ENVIRONMENT', 'production')
    const { sent } = microsoft365()
    const { adapter, info } = startAdapter()

    await adapter?.sendEmail(reset())
    await adapter?.sendEmail({
      to: 'office@example.test',
      subject: 'Website message from Ann Lee',
      html: '<p>A message from the Contact page</p>',
    })
    expect(sent.map(({ subject }) => subject)).toEqual([
      PASSWORD_RESET_SUBJECT,
      'Website message from Ann Lee',
    ])
    expect(sent[0].body.content).toBe(passwordResetHTML(token))
    expect(sent[1].body.content).toBe('<p>A message from the Contact page</p>')
    expect(info).not.toHaveBeenCalled()
  })

  describe('from the staging site', () => {
    it('sends a password reset to its one address, saying in the subject and first that it’s the test copy', async () => {
      withIdentity()
      vi.stubEnv('SITE_ENVIRONMENT', 'staging')
      const { sent } = microsoft365()
      const { adapter, info } = startAdapter()
      expect(adapter?.name).toBe('staging-resets-only')

      await adapter?.sendEmail(reset())
      expect(sent).toHaveLength(1)
      expect(sent[0].subject).toBe(`Staging site: ${PASSWORD_RESET_SUBJECT}`)
      expect(sent[0].toRecipients).toEqual([{ emailAddress: { address: 'ann@example.test' } }])
      expect(sent[0].body.content).toBe(`${STAGING_EMAIL_NOTE}${passwordResetHTML(token)}`)
      expect(sent[0].body.content).toContain(`<a href="${link}">`)
      expect(STAGING_EMAIL_NOTE).toContain('from the staging site, a test copy')
      expect(STAGING_EMAIL_NOTE).toContain('choose a different password from your real one')
      expect(info).not.toHaveBeenCalled()
    })

    it.each<[string, Partial<SendEmailOptions>]>([
      [
        'a Contact page message',
        { subject: 'Website message from Ann Lee', html: '<p>A message</p>', text: 'A message' },
      ],
      ['a form’s email', { subject: 'Thanks for signing up', html: '<p>See you there</p>' }],
      ['the reset’s subject with other words', { html: `<p>Visit <a href="${link}">this</a></p>` }],
      ['the reset’s words with another link', { html: passwordResetHTML('not-a-token') }],
      ['a reset with text of its own besides', { text: 'Something else' }],
      ['a reset to two addresses', { to: ['ann@example.test', 'bob@example.test'] }],
      ['a reset to two addresses in one', { to: 'ann@example.test, bob@example.test' }],
      ['a reset with a copy to someone', { cc: 'bob@example.test' }],
      ['a reset with a blind copy to someone', { bcc: ['bob@example.test'] }],
      [
        'a reset with an attachment',
        { attachments: [{ filename: 'a.txt', content: 'hi', contentType: 'text/plain' }] },
      ],
    ])('never sends anything else, such as %s, and the log says so', async (_, change) => {
      withIdentity()
      vi.stubEnv('SITE_ENVIRONMENT', 'staging')
      const { fetchMock } = microsoft365()
      const { adapter, info } = startAdapter()

      const email = { ...reset(), ...change }
      await adapter?.sendEmail(email)
      expect(fetchMock).not.toHaveBeenCalled()
      const to = [email.to].flat().length
      expect(info).toHaveBeenCalledWith(
        `Email not sent: the staging site sends only password-reset emails (to ${to} address${to === 1 ? '' : 'es'}, subject "${email.subject}")`,
      )
      // Not the email itself, which may hold a password-reset link
      expect(JSON.stringify(info.mock.calls)).not.toContain(token)
    })

    it('sends nothing at all without an identity, and the log says so', async () => {
      vi.stubEnv('IDENTITY_ENDPOINT', '')
      vi.stubEnv('SITE_ENVIRONMENT', 'staging')
      const { fetchMock } = microsoft365()
      const { adapter, info } = startAdapter()
      expect(adapter?.name).toBe('staging-resets-only')

      await adapter?.sendEmail(reset())
      expect(fetchMock).not.toHaveBeenCalled()
      expect(info).toHaveBeenCalledWith(
        `Email not sent: the staging site has no managed identity to send it with (to 1 address, subject "${PASSWORD_RESET_SUBJECT}")`,
      )
      expect(JSON.stringify(info.mock.calls)).not.toContain(token)
    })
  })
})

describe('saying it’s the staging site', () => {
  const render = () => ({
    site: renderToStaticMarkup(createElement(StagingBanner)),
    admin: renderToStaticMarkup(createElement(AdminStagingBanner)),
    signIn: renderToStaticMarkup(createElement(BeforeLogin)),
  })

  it.each([undefined, 'production'])('says nothing with SITE_ENVIRONMENT=%j', (value) => {
    vi.stubEnv('SITE_ENVIRONMENT', value)
    const { site, admin, signIn } = render()
    expect(site).toBe('')
    expect(admin).toBe('')
    expect(signIn).not.toContain('staging')
  })

  it('says so on every page, above the admin and on the sign-in page', () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const { site, admin, signIn } = render()
    // React escapes the apostrophes in the text
    const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'")
    expect(text(site)).toBe(STAGING_NOTICE)
    expect(site).toContain('role="note"')
    expect(text(admin)).toBe(`Staging site. ${STAGING_NOTICE} ${STAGING_SWITCHED_OFF}`)
    expect(text(admin)).toContain('sends only password-reset emails, posts nothing to GroupMe')
    // Everyone signs in with their own account, once they've asked for a password, which isn't
    // their real one: a branch being tried out sees what's typed there
    expect(text(signIn)).toContain(`${STAGING_NOTICE} ${STAGING_SIGN_IN}`)
    expect(STAGING_SIGN_IN).toContain('“Forgot password?”')
    expect(STAGING_SIGN_IN).toContain('different from your real one')
  })

  it('puts the site’s note in a landmark', () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    expect(render().site).toMatch(/^<div aria-label="Staging site" role="region">/)
  })

  it('says in the admin that it reads the public calendar, once it has the calendar’s API key', () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'calendar-id-test@group.calendar.google.com')
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', 'AIzaTestOnly-calendar-key-0000')
    const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'")
    const { admin } = render()
    expect(text(admin)).toBe(`Staging site. ${STAGING_NOTICE} ${STAGING_SWITCHED_OFF_BUT_CALENDAR}`)
    expect(text(admin)).toContain('reads nothing from Google but the church’s public calendar')
    expect(admin).not.toContain('AIzaTestOnly')
  })
})
