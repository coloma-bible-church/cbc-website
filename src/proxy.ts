/**
 * Slows down password guessing, reset-email and form spam from any one client. Payload has no rate
 * limiting of its own: it only locks an account after 5 wrong passwords and sends one reset email
 * per account every 15 minutes. The site runs on one App Service instance, so counting in memory
 * is enough.
 */
import { CONTACT_ENDPOINT, resultPath, wantsJson } from '@/messages/form'

const WINDOW_MS = 15 * 60 * 1000
// POST requests a client may make to each path in a window
const LIMITS: Record<string, number> = {
  '/api/users/login': 10,
  '/api/users/forgot-password': 5,
  '/api/users/reset-password': 10,
  '/api/users/unlock': 10,
  '/api/form-submissions': 10,
  // The Contact page's messages: each is emailed to the church
  [CONTACT_ENDPOINT]: 5,
}
// Far more clients than post here in any 15 minutes; past it the oldest are forgotten
const MAX_KEYS = 10_000

export const config = {
  // Only the API and the admin run the proxy, so pages stay static
  matcher: ['/api/:path*', '/admin/:path*'],
}

type Window = { count: number; resetAt: number }

/** Counts requests per key in fixed windows, keeping at most maxKeys keys */
export function createRateLimiter(maxKeys = MAX_KEYS) {
  const windows = new Map<string, Window>()
  return {
    /** Counts a request. Returns the seconds left in its window once over the limit, else 0. */
    hit(key: string, limit: number, now = Date.now()): number {
      let window = windows.get(key)
      if (!window || window.resetAt <= now) {
        // Map keeps insertion order, so re-adding keeps the oldest windows first
        windows.delete(key)
        for (const [oldKey, old] of windows) {
          if (old.resetAt > now && windows.size < maxKeys) break
          windows.delete(oldKey)
        }
        window = { count: 0, resetAt: now + WINDOW_MS }
        windows.set(key, window)
      }
      window.count++
      return window.count > limit ? Math.ceil((window.resetAt - now) / 1000) : 0
    },
    get size() {
      return windows.size
    },
  }
}

/**
 * The client's address as App Service's front end saw it. The front end appends it to
 * X-Forwarded-For (with the port), so only the last entry can be trusted: earlier ones are
 * whatever the client sent. An IPv6 client usually has a whole /64, so it counts as one.
 */
export function clientAddress(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  let address = (forwarded || headers.get('x-client-ip')?.trim() || '').toLowerCase()
  if (!address) return 'unknown'

  // "203.0.113.5:51234", "[2001:db8::1]:51234", "::ffff:203.0.113.5", "fe80::1%eth0"
  address = /^\[([^\]]+)\]/.exec(address)?.[1] ?? address.replace(/^([\d.]+):\d+$/, '$1')
  address = address.replace(/%.*$/, '').replace(/^::ffff:(?=[\d.]+$)/, '')
  if (!address.includes(':')) return address

  const [head, tail = ''] = address.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = Array<string>(Math.max(8 - left.length - right.length, 0)).fill('0')
  const prefix = [...left, ...zeros, ...right].slice(0, 4)
  return `${prefix.map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

const limiter = createRateLimiter()

export function proxy(request: Request) {
  // Payload decodes the path (/api/users/%6Cogin logs in) and ignores case and a trailing slash
  let path = new URL(request.url).pathname
  try {
    path = decodeURIComponent(path)
  } catch {
    // A malformed escape reaches no endpoint
  }
  path = path.toLowerCase().replace(/\/+$/, '')

  if (request.method !== 'POST') return
  const limit = LIMITS[path]
  if (!limit) return

  const retryAfter = limiter.hit(`${path} ${clientAddress(request.headers)}`, limit)
  if (!retryAfter) return
  if (path === CONTACT_ENDPOINT && !wantsJson(request.headers)) {
    // The Contact page's form, sent without JavaScript: back to the page, which says to wait
    return Response.redirect(new URL(resultPath('busy'), request.url), 303)
  }
  const minutes = Math.ceil(retryAfter / 60)
  // In Payload's error format, which the admin panel and the site's forms show
  return Response.json(
    {
      errors: [
        {
          message: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        },
      ],
    },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } },
  )
}
