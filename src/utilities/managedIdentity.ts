import { APIError } from 'payload'

import { errorText } from './errorText'

// A token is renewed this long before it expires, so one never runs out mid-request
const RENEW_BEFORE_MS = 5 * 60 * 1000
// The endpoint is on the same machine, so anything slower has gone wrong
const TIMEOUT_MS = 8_000
/**
 * The pause before each retry. The endpoint can be briefly unready, as while the site restarts
 * after a deploy, so a request that gets no answer, or a 404, 429 or 5xx, is tried again, waiting
 * longer each time, as Microsoft advises for it.
 */
export const RETRY_DELAYS_MS = [1_000, 3_000]

const worthRetrying = (status: number) => status === 404 || status === 429 || status >= 500
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Whether the App Service managed identity can be reached. App Service sets these for a web app
 * with an identity; local development, the tests and other computers don't have them.
 */
export const hasManagedIdentity = (): boolean =>
  Boolean(process.env.IDENTITY_ENDPOINT && process.env.IDENTITY_HEADER)

/**
 * Returns a function that gets an access token for `resource` from the App Service managed
 * identity endpoint, kept until 5 minutes before it expires. The web app signs in as itself this
 * way, so there's no secret to store or rotate. `purpose` names what the token is for in errors
 * ("email", "Google").
 */
export function managedIdentityToken(resource: string, purpose: string): () => Promise<string> {
  let cached: { token: string; expiresAt: number } | undefined
  // Callers at the same moment share one request
  let pending: Promise<string> | undefined

  const fetchToken = async () => {
    const { IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env
    if (!IDENTITY_ENDPOINT || !IDENTITY_HEADER) {
      throw new APIError(
        `Getting a token for ${purpose} needs the App Service managed identity`,
        500,
      )
    }
    const url = `${IDENTITY_ENDPOINT}?api-version=2019-08-01&resource=${encodeURIComponent(resource)}`
    let res: Response | undefined
    for (let attempt = 0; ; attempt++) {
      const last = attempt === RETRY_DELAYS_MS.length
      try {
        res = await fetch(url, {
          headers: { 'X-IDENTITY-HEADER': IDENTITY_HEADER },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (err) {
        if (last) {
          throw new APIError(
            `Error getting a token for ${purpose}: the managed identity endpoint didn’t answer (${describe(err)})`,
            500,
          )
        }
        await pause(RETRY_DELAYS_MS[attempt])
        continue
      }
      if (res.ok || last || !worthRetrying(res.status)) break
      await res.body?.cancel()
      await pause(RETRY_DELAYS_MS[attempt])
    }
    if (!res.ok) {
      // 500 keeps the identity endpoint's error out of API responses; Payload still logs it
      throw new APIError(
        `Error getting a token for ${purpose}: ${res.status} ${await errorText(res)}`,
        500,
      )
    }
    const data = (await res.json()) as { access_token?: string; expires_on?: number | string }
    if (!data.access_token) {
      throw new APIError(`Error getting a token for ${purpose}: the answer had no token`, 500)
    }
    cached = { token: data.access_token, expiresAt: Number(data.expires_on) * 1000 }
    return cached.token
  }

  return async () => {
    if (cached && cached.expiresAt - Date.now() > RENEW_BEFORE_MS) return cached.token
    pending ??= fetchToken().finally(() => {
      pending = undefined
    })
    return pending
  }
}

/** A failed fetch's reason, without the request (whose address could carry a token) */
export function describe(err: unknown): string {
  if ((err as { name?: unknown } | null)?.name === 'TimeoutError') return 'it timed out'
  const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code
  return typeof code === 'string' ? code : 'the connection failed'
}
