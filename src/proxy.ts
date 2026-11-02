/**
 * Slows down password guessing, reset-email and form spam from any one client. Payload has no rate
 * limiting of its own: it only locks an account after 5 wrong passwords and sends one reset email
 * per account every 15 minutes. The site runs on one App Service instance, so counting in memory
 * is enough.
 *
 * Also pauses every change to the site while its content is copied to another database, which
 * would leave the change behind (see `paused`).
 */

const WINDOW_MS = 15 * 60 * 1000
// POST requests a client may make to each path in a window
const LIMITS: Record<string, number> = {
  '/api/users/login': 10,
  '/api/users/forgot-password': 5,
  '/api/users/reset-password': 10,
  '/api/users/unlock': 10,
  '/api/form-submissions': 10,
}
// Far more clients than post here in any 15 minutes; past it the oldest are forgotten
const MAX_KEYS = 10_000

export const config = {
  // Only the API, the admin and the template's /next routes run the proxy, so pages stay static
  matcher: ['/api/:path*', '/admin/:path*', '/next/:path*'],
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

const READS = ['GET', 'HEAD', 'OPTIONS']

/**
 * While the Move database workflow copies the site's content to PostgreSQL, and until the deploy
 * that switches to it, the web app's DATABASE_MOVE setting is "copying", then "copied" ("Moving to
 * PostgreSQL" in docs/OPERATIONS.md). Anything saved then would stay behind in the old database, so
 * visitors can read the site, but nobody can sign in, save, upload or send a form. The 5-minute
 * call that runs scheduled publishing is answered without running it, so the site-down alert stays
 * quiet. The deploy's settings leave DATABASE_MOVE out, which ends the pause.
 */
function paused(request: Request, path: string): Response | undefined {
  const move = process.env.DATABASE_MOVE
  if (!move) return
  const headers = { 'X-Database-Move': move, 'Retry-After': '1800' }
  const message =
    'The website is moving to a new database, so changes are paused until it’s done. ' +
    'Try again in an hour.'
  if (path === '/api/payload-jobs/run') return Response.json({ message }, { headers })
  if (READS.includes(request.method)) return
  return path.startsWith('/api/')
    ? Response.json({ errors: [{ message }] }, { status: 503, headers })
    : new Response(message, {
        status: 503,
        headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
      })
}

export function proxy(request: Request) {
  // Payload decodes the path (/api/users/%6Cogin logs in) and ignores case and a trailing slash
  let path = new URL(request.url).pathname
  try {
    path = decodeURIComponent(path)
  } catch {
    // A malformed escape reaches no endpoint
  }
  path = path.toLowerCase().replace(/\/+$/, '')
  const pause = paused(request, path)
  if (pause) return pause

  if (request.method !== 'POST') return
  const limit = LIMITS[path]
  if (!limit) return

  const retryAfter = limiter.hit(`${path} ${clientAddress(request.headers)}`, limit)
  if (!retryAfter) return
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
