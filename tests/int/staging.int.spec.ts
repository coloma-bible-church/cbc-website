// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Payload } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'

import BeforeLogin from '@/components/BeforeLogin'
import { StagingBanner } from '@/components/StagingBanner'
import { AdminStagingBanner } from '@/components/StagingBanner/Admin'
import { emailAdapter } from '@/email/adapter'
import {
  isStaging,
  siteEnvironment,
  STAGING_NOTICE,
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

  it('is never sent from the staging site, even with an identity, and the log says so', async () => {
    withIdentity()
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
    const { adapter, info } = startAdapter()
    expect(adapter?.name).toBe('staging-no-email')

    await adapter?.sendEmail({
      to: ['ann@example.test', 'bob@example.test'],
      subject: 'Reset your password',
      html: '<p>A link that mustn’t reach anyone</p>',
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledWith(
      'Email not sent: the staging site sends no email (to 2 addresses, subject "Reset your password")',
    )
    // Not the email itself, which may hold a password-reset link
    expect(JSON.stringify(info.mock.calls)).not.toContain('mustn’t reach')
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
    expect(text(admin)).toContain('sends no email, posts nothing to GroupMe and reads nothing')
    expect(text(signIn)).toContain(`${STAGING_NOTICE} Sign in with a staging test account.`)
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
