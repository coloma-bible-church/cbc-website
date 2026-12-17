// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
const AZURE_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl'
const FEDERATED_TOKEN = 'ya29.federated-test-token'
const GOOGLE_TOKEN = 'ya29.service-account-test-token'

const fetchMock = vi.fn<typeof fetch>()

// Each test gets fresh modules, so no token is left over from the one before
const load = async () => {
  vi.resetModules()
  return {
    auth: await import('@/google/auth'),
    config: await import('@/google/config'),
    drive: await import('@/google/drive'),
  }
}

const inAnHour = () => new Date(Date.now() + 3600_000).toISOString()

const azureAnswer = () =>
  Response.json({
    access_token: AZURE_TOKEN,
    expires_on: String(Math.floor(Date.now() / 1000) + 3600),
  })
const stsAnswer = () =>
  Response.json({
    access_token: FEDERATED_TOKEN,
    issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    token_type: 'Bearer',
    expires_in: 3599,
  })
const iamAnswer = (expireTime = inAnHour()) =>
  Response.json({ accessToken: GOOGLE_TOKEN, expireTime })

/** Answers the three sign-in steps in order, then whatever else the test gives */
function signInWorks(...more: Response[]) {
  fetchMock.mockResolvedValueOnce(azureAnswer())
  fetchMock.mockResolvedValueOnce(stsAnswer())
  fetchMock.mockResolvedValueOnce(iamAnswer())
  for (const res of more) fetchMock.mockResolvedValueOnce(res)
}

const call = (n: number) => {
  const [url, init] = fetchMock.mock.calls[n]
  return { url: String(url), init: init ?? {} }
}

// The first import loads Payload, which takes a while
beforeAll(async () => {
  await load()
})

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('googleAccessToken', () => {
  it('exchanges the web app’s Azure token for the service account’s token', async () => {
    const { auth } = await load()
    signInWorks()
    await expect(auth.googleAccessToken()).resolves.toBe(GOOGLE_TOKEN)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // 1. The managed identity, for the audience Google trusts
    const azure = call(0)
    expect(azure.url).toBe(
      `${SETTINGS.IDENTITY_ENDPOINT}?api-version=2019-08-01&resource=${encodeURIComponent(SETTINGS.GOOGLE_AUDIENCE)}`,
    )
    expect(azure.init.headers).toEqual({ 'X-IDENTITY-HEADER': SETTINGS.IDENTITY_HEADER })

    // 2. Google's Security Token Service, as a form
    const sts = call(1)
    expect(sts.url).toBe('https://sts.googleapis.com/v1/token')
    expect(sts.init.method).toBe('POST')
    expect(sts.init.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' })
    expect(sts.init.headers).not.toHaveProperty('Authorization')
    expect(Object.fromEntries(sts.init.body as URLSearchParams)).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience: `//iam.googleapis.com/${SETTINGS.GOOGLE_WORKLOAD_PROVIDER}`,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      subject_token: AZURE_TOKEN,
    })

    // 3. IAM Credentials, as the federated identity, for read-only scopes
    const iam = call(2)
    expect(iam.url).toBe(
      'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
        'site-reader%40test-project.iam.gserviceaccount.com:generateAccessToken',
    )
    expect(iam.init.method).toBe('POST')
    expect(iam.init.headers).toEqual({
      Authorization: `Bearer ${FEDERATED_TOKEN}`,
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(iam.init.body as string)).toEqual({
      scope: [
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/calendar.events.readonly',
      ],
    })
  })

  it('accepts the provider setting in Google’s own //iam.googleapis.com/ form', async () => {
    vi.stubEnv(
      'GOOGLE_WORKLOAD_PROVIDER',
      `//iam.googleapis.com/${SETTINGS.GOOGLE_WORKLOAD_PROVIDER}`,
    )
    const { auth } = await load()
    signInWorks()
    await auth.googleAccessToken()
    expect((call(1).init.body as URLSearchParams).get('audience')).toBe(
      `//iam.googleapis.com/${SETTINGS.GOOGLE_WORKLOAD_PROVIDER}`,
    )
  })

  it('keeps the token until 5 minutes before it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-13T15:00:00Z'))
    const { auth } = await load()
    signInWorks()
    await auth.googleAccessToken()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // 54 minutes later, the same token
    vi.setSystemTime(new Date('2026-12-13T15:54:00Z'))
    await expect(auth.googleAccessToken()).resolves.toBe(GOOGLE_TOKEN)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Within 5 minutes of expiring, a new one; the Azure token is renewed too
    vi.setSystemTime(new Date('2026-12-13T15:56:00Z'))
    signInWorks()
    await auth.googleAccessToken()
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('signs in once for callers at the same moment', async () => {
    const { auth } = await load()
    signInWorks()
    const tokens = await Promise.all([auth.googleAccessToken(), auth.googleAccessToken()])
    expect(tokens).toEqual([GOOGLE_TOKEN, GOOGLE_TOKEN])
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('says which step failed, with the status and Google’s error, and no token', async () => {
    const { auth } = await load()
    fetchMock.mockResolvedValueOnce(azureAnswer()).mockResolvedValueOnce(
      Response.json(
        {
          error: 'invalid_grant',
          error_description: `The audience in ${AZURE_TOKEN} does not match`,
        },
        { status: 400 },
      ),
    )
    const error = await auth.googleAccessToken().catch((err: unknown) => err)
    expect(error).toBeInstanceOf(auth.GoogleError)
    expect(error).toMatchObject({ step: 'token-exchange', status: 400 })
    const { message } = error as Error
    expect(message).toContain('exchanging the Azure token at Google')
    expect(message).toContain('HTTP 400 invalid_grant - The audience in <token> does not match')
    expect(message).not.toContain(AZURE_TOKEN)

    // Nothing failed is kept: the next call tries Google again (the Azure token still holds)
    fetchMock.mockResolvedValueOnce(stsAnswer()).mockResolvedValueOnce(iamAnswer())
    await expect(auth.googleAccessToken()).resolves.toBe(GOOGLE_TOKEN)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('reports impersonation errors in Google’s JSON error format', async () => {
    const { auth } = await load()
    fetchMock
      .mockResolvedValueOnce(azureAnswer())
      .mockResolvedValueOnce(stsAnswer())
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: 403,
              message: "Permission 'iam.serviceAccounts.getAccessToken' denied",
              status: 'PERMISSION_DENIED',
            },
          },
          { status: 403 },
        ),
      )
    const error = (await auth.googleAccessToken().catch((err: unknown) => err)) as Error
    expect(error).toMatchObject({ step: 'impersonation', status: 403 })
    expect(error.message).toContain(
      "HTTP 403 PERMISSION_DENIED - Permission 'iam.serviceAccounts.getAccessToken' denied",
    )
    expect(error.message).not.toContain(FEDERATED_TOKEN)
  })

  it('reports a failed Azure token as its own step', async () => {
    const { auth } = await load()
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: 'invalid_resource', error_description: 'No app' }, { status: 400 }),
    )
    const error = (await auth.googleAccessToken().catch((err: unknown) => err)) as Error
    expect(error).toMatchObject({ step: 'azure-token' })
    expect(error.message).toContain(
      'Error getting a token for Google: 400 invalid_resource - No app',
    )
    // A request the endpoint turns down isn't tried again
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('asks the Azure endpoint again when it’s briefly unready, as while the site restarts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const { auth } = await load()
    const timedOut = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    })
    fetchMock
      .mockRejectedValueOnce(timedOut)
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
    signInWorks()
    const token = auth.googleAccessToken()
    await vi.advanceTimersByTimeAsync(4_000)
    await expect(token).resolves.toBe(GOOGLE_TOKEN)
    expect(fetchMock).toHaveBeenCalledTimes(5)
    for (const n of [0, 1, 2]) expect(call(n).url).toContain(SETTINGS.IDENTITY_ENDPOINT)
  })

  it('gives up on the Azure endpoint after three tries', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const { auth } = await load()
    const timedOut = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    })
    fetchMock.mockRejectedValue(timedOut)
    const token = auth.googleAccessToken().catch((err: unknown) => err)
    await vi.advanceTimersByTimeAsync(4_000)
    const error = (await token) as Error
    expect(error).toMatchObject({ step: 'azure-token' })
    expect(error.message).toContain('the managed identity endpoint didn’t answer (it timed out)')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('reports Google not answering', async () => {
    const { auth } = await load()
    fetchMock
      .mockResolvedValueOnce(azureAnswer())
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }))
    const error = (await auth.googleAccessToken().catch((err: unknown) => err)) as Error
    expect(error).toMatchObject({ step: 'token-exchange', status: undefined })
    expect(error.message).toContain('Google didn’t answer (ENOTFOUND)')
  })

  it('isn’t configured without the settings or the managed identity, and calls nothing', async () => {
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT', '')
    vi.stubEnv('IDENTITY_ENDPOINT', '')
    const { auth, config } = await load()
    expect(config.googleSignIn()).toBeUndefined()
    expect(config.bulletinConfigured()).toBe(false)
    expect(config.calendarConfigured()).toBe(false)
    expect(config.missingSignInSettings()).toEqual([
      'GOOGLE_SERVICE_ACCOUNT',
      'the App Service managed identity',
    ])
    const error = await auth.googleAccessToken().catch((err: unknown) => err)
    expect(error).toBeInstanceOf(auth.GoogleNotConfiguredError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the bulletin Doc', () => {
  const PDF = Buffer.from('%PDF-1.4\n% test\n%%EOF\n')

  it('reads its name and when it was last edited', async () => {
    const { drive } = await load()
    signInWorks(
      Response.json({
        name: 'Weekly bulletin',
        modifiedTime: '2026-12-13T14:58:00.000Z',
        mimeType: 'application/vnd.google-apps.document',
      }),
    )
    await expect(drive.bulletinDocInfo()).resolves.toEqual({
      name: 'Weekly bulletin',
      modifiedTime: '2026-12-13T14:58:00.000Z',
      mimeType: 'application/vnd.google-apps.document',
    })
    const { url, init } = call(3)
    expect(url).toBe(
      `https://www.googleapis.com/drive/v3/files/${SETTINGS.GOOGLE_BULLETIN_DOC}` +
        '?fields=name%2CmodifiedTime%2CmimeType&supportsAllDrives=true',
    )
    expect(init.headers).toEqual({ Authorization: `Bearer ${GOOGLE_TOKEN}` })
  })

  it('exports it as a PDF', async () => {
    const { drive } = await load()
    signInWorks(new Response(PDF, { headers: { 'Content-Type': 'application/pdf' } }))
    const pdf = await drive.exportBulletinPdf()
    expect(pdf.equals(PDF)).toBe(true)
    expect(call(3).url).toBe(
      `https://www.googleapis.com/drive/v3/files/${SETTINGS.GOOGLE_BULLETIN_DOC}/export?mimeType=application%2Fpdf`,
    )
  })

  it('turns down an answer that isn’t a PDF', async () => {
    const { drive } = await load()
    signInWorks(new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }))
    await expect(drive.exportBulletinPdf()).rejects.toThrow('the answer wasn’t a PDF (text/html')
  })

  it('keeps the Doc’s id out of Google’s errors', async () => {
    const { drive } = await load()
    signInWorks(
      Response.json(
        {
          error: {
            code: 404,
            message: `File not found: ${SETTINGS.GOOGLE_BULLETIN_DOC}.`,
            status: 'NOT_FOUND',
          },
        },
        { status: 404 },
      ),
    )
    const error = (await drive.bulletinDocInfo().catch((err: unknown) => err)) as Error
    expect(error).toMatchObject({ step: 'drive', status: 404 })
    expect(error.message).toContain('HTTP 404 NOT_FOUND - File not found: <bulletin Doc>.')
    expect(error.message).not.toContain(SETTINGS.GOOGLE_BULLETIN_DOC)
  })

  it('signs in again when Google stops taking the token', async () => {
    const { drive } = await load()
    signInWorks(new Response('{}', { status: 401 }))
    await expect(drive.bulletinDocInfo()).rejects.toThrow('HTTP 401')
    // The Azure token still holds, so only Google's two steps again
    fetchMock
      .mockResolvedValueOnce(stsAnswer())
      .mockResolvedValueOnce(iamAnswer())
      .mockResolvedValueOnce(
        Response.json({ name: 'Weekly bulletin', modifiedTime: '', mimeType: '' }),
      )
    await drive.bulletinDocInfo()
    expect(fetchMock).toHaveBeenCalledTimes(7)
    expect(call(4).url).toBe('https://sts.googleapis.com/v1/token')
  })

  it('needs GOOGLE_BULLETIN_DOC', async () => {
    vi.stubEnv('GOOGLE_BULLETIN_DOC', '')
    const { auth, drive } = await load()
    await expect(drive.exportBulletinPdf()).rejects.toBeInstanceOf(auth.GoogleNotConfiguredError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
