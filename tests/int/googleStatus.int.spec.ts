// @vitest-environment node
import type { Payload } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}))

// Made-up values, easy to spot anywhere they mustn't be
const SETTINGS = {
  IDENTITY_ENDPOINT: 'http://identity.local/msi/token',
  IDENTITY_HEADER: 'identity-header-value',
  GOOGLE_AUDIENCE: 'api://00000000-test-audience',
  GOOGLE_WORKLOAD_PROVIDER:
    'projects/123456/locations/global/workloadIdentityPools/azure/providers/church-tenant',
  GOOGLE_SERVICE_ACCOUNT: 'site-reader@test-project.iam.gserviceaccount.com',
  GOOGLE_BULLETIN_DOC: 'doc-id-0123456789abcdef',
  GOOGLE_CALENDAR_ID: 'calendar-id-test@group.calendar.google.com',
}

type Answers = { sts?: () => Response; drive?: () => Response; calendar?: () => Response }
let answers: Answers = {}

// Google, as the website sees it, by address
const fetchMock = vi.fn<typeof fetch>(async (input) => {
  const url = String(input)
  if (url.startsWith(SETTINGS.IDENTITY_ENDPOINT)) {
    return Response.json({ access_token: 'azure', expires_on: String(Date.now() / 1000 + 3600) })
  }
  if (url.startsWith('https://sts.googleapis.com/')) {
    return answers.sts?.() ?? Response.json({ access_token: 'ya29.federated' })
  }
  if (url.startsWith('https://iamcredentials.googleapis.com/')) {
    return Response.json({
      accessToken: 'ya29.google',
      expireTime: new Date(Date.now() + 3600_000).toISOString(),
    })
  }
  if (url.startsWith('https://www.googleapis.com/drive/')) {
    return (
      answers.drive?.() ??
      Response.json({
        name: 'Weekly bulletin',
        modifiedTime: '2026-12-13T14:58:00.000Z',
        mimeType: 'application/vnd.google-apps.document',
      })
    )
  }
  if (url.startsWith('https://www.googleapis.com/calendar/')) {
    return (
      answers.calendar?.() ??
      Response.json({
        summary: 'Church events',
        items: [
          {
            id: 'a',
            summary: 'Potluck',
            start: { date: '2026-12-20' },
            end: { date: '2026-12-21' },
          },
          {
            id: 'b',
            summary: 'Elders',
            visibility: 'private',
            start: { date: '2026-12-21' },
            end: { date: '2026-12-22' },
          },
        ],
      })
    )
  }
  return new Response('Not found', { status: 404 })
})

const notFound = (message: string) => () =>
  Response.json({ error: { code: 404, message, status: 'NOT_FOUND' } }, { status: 404 })

type Status = typeof import('@/google/status')
let status: Status

// Fresh modules, so no token is left over from another test
const load = async () => {
  vi.resetModules()
  status = await import('@/google/status')
}

beforeAll(async () => {
  // The first import loads Payload, which takes a while
  await load()
})

beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock)
  for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value)
  await load()
})

afterEach(() => {
  answers = {}
  fetchMock.mockClear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const now = new Date('2026-12-14T15:00:00.000Z')

describe('checkGoogleStatus', () => {
  it('says what it reads when everything works', async () => {
    const result = await status.checkGoogleStatus(now)
    expect(result).toMatchObject({
      configured: true,
      serviceAccount: SETTINGS.GOOGLE_SERVICE_ACCOUNT,
      signIn: { state: 'ok' },
      bulletinDoc: { state: 'ok', name: 'Weekly bulletin' },
      // The private event isn't counted: the website never shows it
      calendar: { state: 'ok', name: 'Church events', upcomingEvents: 1 },
    })
    // The time as the site writes one (src/utilities/clock.ts), joined to its pm
    expect(result.bulletinDoc.summary).toBe(
      'Reads “Weekly bulletin”, last edited Sunday, December 13, 2026 at 9:58\u00a0am.',
    )
    expect(result.calendar.summary).toBe(
      'Reads “Church events”: 1 event in the next 120 days that the website can show.',
    )
  }, 30_000)

  it('says how to share a Doc or calendar it can’t read, without their ids or a token', async () => {
    answers.drive = notFound(`File not found: ${SETTINGS.GOOGLE_BULLETIN_DOC}.`)
    answers.calendar = notFound('Not Found')
    const result = await status.checkGoogleStatus(now)
    expect(result.signIn.state).toBe('ok')
    expect(result.bulletinDoc).toMatchObject({ state: 'failed' })
    expect(result.bulletinDoc.fix).toContain(
      `Whoever owns the bulletin Doc should share it with ${SETTINGS.GOOGLE_SERVICE_ACCOUNT} as a Viewer`,
    )
    expect(result.bulletinDoc.fix).toContain('never its folder')
    expect(result.calendar).toMatchObject({ state: 'failed' })
    expect(result.calendar.fix).toContain(
      `Whoever owns the calendar should share it with ${SETTINGS.GOOGLE_SERVICE_ACCOUNT}, with “See all event details”`,
    )
    const json = JSON.stringify(result)
    expect(json).not.toContain(SETTINGS.GOOGLE_BULLETIN_DOC)
    expect(json).not.toContain(SETTINGS.GOOGLE_CALENDAR_ID)
    expect(json).not.toContain('ya29')
  })

  it('says when the Doc isn’t a Google Doc', async () => {
    answers.drive = () =>
      Response.json({ name: 'Bulletin.pdf', modifiedTime: '', mimeType: 'application/pdf' })
    const result = await status.checkGoogleStatus(now)
    expect(result.bulletinDoc).toMatchObject({ state: 'failed', name: 'Bulletin.pdf' })
    expect(result.bulletinDoc.summary).toContain('isn’t a Google Doc')
  })

  it('stops at a failed sign-in, and says what to run', async () => {
    answers.sts = () =>
      Response.json(
        { error: 'invalid_grant', error_description: 'The audience does not match' },
        { status: 400 },
      )
    const result = await status.checkGoogleStatus(now)
    expect(result.signIn).toMatchObject({ state: 'failed' })
    expect(result.signIn.summary).toContain('HTTP 400 invalid_grant - The audience does not match')
    expect(result.signIn.fix).toMatch(/^Tell the webmaster, who can fix it\./)
    expect(result.signIn.fix).toContain('run scripts/setup-google.sh again')
    expect(result.signIn.fix).toContain('upload each Sunday’s bulletin here by hand')
    expect(result.bulletinDoc.state).toBe('skipped')
    expect(result.calendar.state).toBe('skipped')
  })

  it('says which setting is empty', async () => {
    vi.stubEnv('GOOGLE_CALENDAR_ID', '')
    const result = await status.checkGoogleStatus(now)
    expect(result.bulletinDoc.state).toBe('ok')
    expect(result.calendar).toMatchObject({ state: 'not-set-up' })
    expect(result.calendar.fix).toContain('Tell the webmaster')
    expect(result.calendar.fix).toContain('set the GOOGLE_CALENDAR_ID GitHub variable')
  })

  it('says Google isn’t set up here, without calling anything', async () => {
    vi.stubEnv('IDENTITY_ENDPOINT', '')
    const result = await status.checkGoogleStatus(now)
    expect(result).toMatchObject({
      configured: false,
      signIn: { state: 'not-set-up' },
      bulletinDoc: { state: 'not-set-up' },
      calendar: { state: 'not-set-up' },
    })
    expect(result.signIn.summary).toContain('the App Service managed identity')
    expect(result.signIn.fix).toContain('If this is the live website, tell the webmaster')
    expect(result.signIn.fix).toContain('upload each Sunday’s bulletin here by hand')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says Google is switched off on the staging site, with every setting there, and asks nothing', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const result = await status.checkGoogleStatus(now)
    expect(result).toMatchObject({
      configured: false,
      serviceAccount: null,
      signIn: { state: 'not-set-up' },
      bulletinDoc: { state: 'not-set-up' },
      calendar: { state: 'not-set-up' },
    })
    expect(result.signIn.summary).toBe(
      'Google is switched off on the staging site, a test copy of the website: it never reads ' +
        'the church’s bulletin Doc or calendar.',
    )
    const { googleAccessToken } = await import('@/google/auth')
    const { bulletinConfigured, calendarConfigured, googleSignIn } = await import('@/google/config')
    expect(googleSignIn()).toBeUndefined()
    expect(bulletinConfigured()).toBe(false)
    expect(calendarConfigured()).toBe(false)
    await expect(googleAccessToken()).rejects.toThrow(/switched off on the staging site/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('checks the calendar on a staging site with the calendar’s API key, and nothing else', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', 'AIzaTestOnly-calendar-key-0000')
    const result = await status.checkGoogleStatus(now)
    expect(result).toMatchObject({
      configured: false,
      signIn: { state: 'not-set-up' },
      bulletinDoc: { state: 'not-set-up' },
      calendar: { state: 'ok', name: 'Church events', upcomingEvents: 1 },
    })
    expect(result.signIn.summary).toBe(
      'Google is switched off on the staging site, a test copy of the website, but for the ' +
        'calendar: it never reads the church’s bulletin Doc, and reads the church’s public ' +
        'calendar with an API key.',
    )
    expect(result.calendar.summary).toBe(
      'Reads “Church events” with an API key: 1 event in the next 120 days that the website can show.',
    )
    // Only the calendar, with the key: no sign-in and no Doc
    expect(fetchMock.mock.calls.map(([url]) => String(url).split('?')[0])).toEqual([
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(SETTINGS.GOOGLE_CALENDAR_ID)}/events`,
    ])
  })

  it('says what to check when the key can’t read the calendar, without the key', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const key = 'AIzaTestOnly-calendar-key-0000'
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', key)
    answers.calendar = () =>
      Response.json(
        { error: { code: 400, message: `API key not valid: ${key}`, status: 'INVALID_ARGUMENT' } },
        { status: 400 },
      )
    const result = await status.checkGoogleStatus(now)
    expect(result.calendar.state).toBe('failed')
    expect(result.calendar.summary).toContain('API key not valid: <API key>')
    expect(result.calendar.fix).toContain('the STAGING_GOOGLE_CALENDAR_API_KEY secret')
    expect(result.calendar.fix).toContain('may use the Google Calendar API')
    expect(JSON.stringify(result)).not.toContain(key)
  })

  it('is kept for a few minutes', async () => {
    await status.getGoogleStatus()
    const calls = fetchMock.mock.calls.length
    await status.getGoogleStatus()
    expect(fetchMock.mock.calls.length).toBe(calls)
  })
})

describe('when the weekly snapshot is taken', () => {
  it('is said from SNAPSHOT_FROM and SNAPSHOT_UNTIL, as the site writes times', async () => {
    const { SNAPSHOT_WINDOW } = await import('@/bulletins/sunday')
    expect(SNAPSHOT_WINDOW).toBe('between 10:30\u00a0am and 12:00\u00a0pm')
  })

  it('is said the same way above the list of bulletins and in the list’s help', async () => {
    const { SNAPSHOT_WINDOW } = await import('@/bulletins/sunday')
    const { GoogleStatus } = await import('@/collections/Bulletins/GoogleStatus')
    // No database here: last Sunday's bulletin just can't be found
    const payload = {
      find: () => Promise.reject(new Error('No database here')),
    } as unknown as Payload
    const user = { id: 1, roles: ['office'], collection: 'users' } as never
    const html = renderToStaticMarkup((await GoogleStatus({ payload, user }))!)
    expect(html).toContain(
      `The website saves the bulletin Doc here as a PDF every Sunday ${SNAPSHOT_WINDOW}.`,
    )

    const { Bulletins } = await import('@/collections/Bulletins')
    expect(Bulletins.admin?.description).toContain(`Every Sunday ${SNAPSHOT_WINDOW} the website`)
  })
})

describe('the weekly services line', () => {
  it('is in the status, with its notes', async () => {
    // The calendar has no weekly events, only one day's potluck
    const result = await status.checkGoogleStatus(now)
    expect(result.services.state).toBe('attention')
    expect(result.services.notes[0]).toContain('The calendar has no weekly events')
  })

  it('is left out where the calendar can’t be read at all', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const result = await status.checkGoogleStatus(now)
    expect(result.services.state).toBe('skipped')
  })

  it('is shown above the list of bulletins, marked as needing attention', async () => {
    const { GoogleStatus } = await import('@/collections/Bulletins/GoogleStatus')
    const payload = {
      find: () => Promise.reject(new Error('No database here')),
    } as unknown as Payload
    const user = { id: 1, roles: ['office'], collection: 'users' } as never
    const html = renderToStaticMarkup((await GoogleStatus({ payload, user }))!)
    expect(html).toContain('<strong>Weekly services:</strong>')
    expect(html).toContain('google-status__check--attention')
    expect(html).toContain('To fix:')
  })
})

describe('the check above the list of bulletins', () => {
  it('is a section headed under the list’s h1, for screen readers’ heading navigation', async () => {
    const { GoogleStatus } = await import('@/collections/Bulletins/GoogleStatus')
    const payload = {
      find: () => Promise.reject(new Error('No database here')),
    } as unknown as Payload
    const user = { id: 1, roles: ['office'], collection: 'users' } as never
    const html = renderToStaticMarkup((await GoogleStatus({ payload, user }))!)
    expect(html).toMatch(/^<section aria-labelledby="google-status-heading" [^>]*>/)
    expect(html).toContain(
      '<h2 class="google-status__heading" id="google-status-heading">Weekly bulletin and Google</h2>',
    )
  })
})
