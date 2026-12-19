import { errorText } from '@/utilities/errorText'
import { describe, managedIdentityToken } from '@/utilities/managedIdentity'

import { isStaging } from '@/utilities/siteEnvironment'

import { googleSignIn, missingSignInSettings, OFF_ON_STAGING, redact } from './config'

export const STS_URL = 'https://sts.googleapis.com/v1/token'
export const IAM_CREDENTIALS_URL =
  'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts'
/**
 * Read-only, and no more than the site uses: drive.readonly is the narrowest scope that can export
 * a Doc the site didn't make; calendar.events.readonly reads events, not calendars' settings.
 */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
]

// Google's tokens last an hour; one is renewed this long before it expires
const RENEW_BEFORE_MS = 5 * 60 * 1000
// Gives up on Google well before App Service's own request timeout
export const GOOGLE_TIMEOUT_MS = 20_000

/** Each step of signing in to Google and reading from it, for saying which one failed */
export type GoogleStep =
  'azure-token' | 'token-exchange' | 'impersonation' | 'drive' | 'drive-export' | 'calendar'

const STEP_NAMES: Record<GoogleStep, string> = {
  'azure-token': 'getting the web app’s Azure token for Google',
  'token-exchange': 'exchanging the Azure token at Google (sts.googleapis.com)',
  impersonation: 'acting as the service account (iamcredentials.googleapis.com)',
  drive: 'reading the bulletin Doc (Google Drive)',
  'drive-export': 'saving the bulletin Doc as a PDF (Google Drive)',
  calendar: 'reading the calendar (Google Calendar)',
}

/**
 * Something Google (or the Azure identity before it) turned down or never answered. The message
 * names the step, the HTTP status and what Google said, with no token and no Doc or calendar id.
 */
export class GoogleError extends Error {
  readonly step: GoogleStep
  /** The HTTP status Google answered with; undefined when it never answered */
  readonly status: number | undefined
  /** What Google said, without ids or tokens */
  readonly detail: string

  constructor(step: GoogleStep, status: number | undefined, detail: string) {
    const safe = redact(detail)
    super(`Google: ${STEP_NAMES[step]} failed: ${status ? `HTTP ${status} ` : ''}${safe}`.trimEnd())
    this.name = 'GoogleError'
    this.step = step
    this.status = status
    this.detail = safe
  }
}

/** The settings for Google aren't there, as in local development and the restore drill */
export class GoogleNotConfiguredError extends Error {
  readonly missing: string[]

  constructor(
    missing: string[],
    message = `Google isn’t set up on this copy of the site: missing ${missing.join(', ')}`,
  ) {
    super(message)
    this.name = 'GoogleNotConfiguredError'
    this.missing = missing
  }
}

/** fetch, with a timeout, that turns a request that never got an answer into a GoogleError */
export async function googleFetch(step: GoogleStep, url: string, init: RequestInit = {}) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) })
  } catch (err) {
    throw new GoogleError(step, undefined, `Google didn’t answer (${describe(err)})`)
  }
}

/** Reads the error from a failed answer, and throws it as a GoogleError */
export async function failed(step: GoogleStep, res: Response): Promise<never> {
  throw new GoogleError(step, res.status, await errorText(res))
}

let azureToken: { audience: string; get: () => Promise<string> } | undefined
let cached: { key: string; token: string; expiresAt: number } | undefined
let pending: { key: string; promise: Promise<string> } | undefined

/**
 * An access token for Google, as the service account, allowed only to read Drive files and
 * calendars shared with it. Signs in without any key:
 *
 * 1. The App Service managed identity gets a token from Microsoft Entra for GOOGLE_AUDIENCE.
 * 2. Google's Security Token Service exchanges it for a federated token, trusting only the live
 *    web app's identity (scripts/setup-google.sh set that up).
 * 3. IAM Credentials turns that into the service account's own access token.
 *
 * Kept until 5 minutes before it expires. Throws GoogleNotConfiguredError where the settings or
 * the identity aren't there, and GoogleError when a step fails. Never logs or returns a token in
 * an error.
 */
export async function googleAccessToken(): Promise<string> {
  const signIn = googleSignIn()
  if (!signIn) {
    throw isStaging()
      ? new GoogleNotConfiguredError([], OFF_ON_STAGING)
      : new GoogleNotConfiguredError(missingSignInSettings())
  }
  // Settings change only with a deploy, but a token is never reused across different ones
  const key = `${signIn.audience}|${signIn.workloadProvider}|${signIn.serviceAccount}`
  if (cached?.key === key && cached.expiresAt - Date.now() > RENEW_BEFORE_MS) return cached.token
  // Callers at the same moment share one sign-in; once it's done, the next starts afresh
  if (pending?.key !== key) {
    const promise: Promise<string> = signInToGoogle(signIn)
      .then(({ token, expiresAt }) => {
        cached = { key, token, expiresAt }
        return token
      })
      .finally(() => {
        if (pending?.promise === promise) pending = undefined
      })
    pending = { key, promise }
  }
  return pending.promise
}

async function signInToGoogle({
  audience,
  workloadProvider,
  serviceAccount,
}: NonNullable<ReturnType<typeof googleSignIn>>) {
  // 1. The web app's own token from Azure, for the audience Google's trust checks
  if (azureToken?.audience !== audience) {
    azureToken = { audience, get: managedIdentityToken(audience, 'Google') }
  }
  let subjectToken: string
  try {
    subjectToken = await azureToken.get()
  } catch (err) {
    throw new GoogleError('azure-token', undefined, (err as Error).message)
  }

  // 2. Exchanged for a federated token (form fields, as Google's own client libraries send them)
  const exchange = await googleFetch('token-exchange', STS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience: `//iam.googleapis.com/${workloadProvider}`,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      subject_token: subjectToken,
    }),
  })
  if (!exchange.ok) await failed('token-exchange', exchange)
  const { access_token: federatedToken } = (await exchange.json()) as { access_token?: string }
  if (!federatedToken) {
    throw new GoogleError('token-exchange', exchange.status, 'the answer had no access token')
  }

  // 3. The service account's own token, with only the scopes the site needs
  const impersonation = await googleFetch(
    'impersonation',
    `${IAM_CREDENTIALS_URL}/${encodeURIComponent(serviceAccount)}:generateAccessToken`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${federatedToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: GOOGLE_SCOPES }),
    },
  )
  if (!impersonation.ok) await failed('impersonation', impersonation)
  const { accessToken, expireTime } = (await impersonation.json()) as {
    accessToken?: string
    expireTime?: string
  }
  const expiresAt = Date.parse(expireTime ?? '')
  if (!accessToken || Number.isNaN(expiresAt)) {
    throw new GoogleError(
      'impersonation',
      impersonation.status,
      'the answer had no access token or expiry time',
    )
  }
  return { token: accessToken, expiresAt }
}

/** GET from a Google API as the service account */
export async function googleGet(step: GoogleStep, url: string): Promise<Response> {
  const token = await googleAccessToken()
  const res = await googleFetch(step, url, { headers: { Authorization: `Bearer ${token}` } })
  // Google no longer takes the token, so the next request signs in again
  if (res.status === 401 && cached?.token === token) cached = undefined
  if (!res.ok) await failed(step, res)
  return res
}

/**
 * GET public data from a Google API with an API key, without signing in: the same answer as
 * googleGet's. The key goes in Google's X-Goog-Api-Key header rather than the address, so it never
 * lands anywhere addresses are logged, and redact (./config) blanks it out of any error.
 */
export async function googleGetWithKey(
  step: GoogleStep,
  url: string,
  key: string,
): Promise<Response> {
  const res = await googleFetch(step, url, { headers: { 'X-Goog-Api-Key': key } })
  if (!res.ok) await failed(step, res)
  return res
}
