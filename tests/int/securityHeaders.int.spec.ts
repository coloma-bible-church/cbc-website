// @vitest-environment node
import { existsSync, readdirSync } from 'fs'
import type { IncomingMessage } from 'http'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { logoSrc } from '@/components/Logo/Logo'
import nextConfig from '../../next.config'

/** The headers Next would send for a request, matched the way its router matches next.config's rules */
async function headersFor(host: string, pathname: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? []
  const req = { headers: { host } } as unknown as IncomingMessage
  return Object.fromEntries(
    rules
      .filter(
        (rule) => getPathMatch(rule.source)(pathname) && matchHas(req, {}, rule.has, rule.missing),
      )
      .flatMap((rule) => rule.headers.map(({ key, value }) => [key.toLowerCase(), value])),
  )
}

function cspDirectives(policy: string): Record<string, string> {
  return Object.fromEntries(
    policy.split(';').map((directive) => {
      const [name, ...values] = directive.trim().split(/\s+/)
      return [name, values.join(' ')]
    }),
  )
}

describe('Content-Security-Policy', () => {
  it.each(['/', '/admin', '/sermons/some-sermon', '/api/users/login'])(
    'restricts framing, plugins, <base> and form targets on %s',
    async (pathname) => {
      const headers = await headersFor('colomabible.org', pathname)

      expect(cspDirectives(headers['content-security-policy'])).toEqual({
        'frame-ancestors': "'self'",
        'object-src': "'none'",
        'base-uri': "'self'",
        'form-action': "'self'",
      })
    },
  )
})

// Payload's admin picks its light or dark theme by this hint. As a critical hint (Critical-CH), it
// makes Chrome load a page twice, so the site's own pages, which have one color scheme, don't ask.
describe('The color-scheme client hint', () => {
  it.each([
    '/',
    '/about',
    '/sermons/some-sermon',
    '/robots.txt',
    '/podcast.xml',
    '/_next/static/chunks/main.js',
    '/api/sermons',
    '/administrator',
  ])("isn't asked for on %s", async (pathname) => {
    const headers = await headersFor('colomabible.org', pathname)

    expect(headers['critical-ch']).toBeUndefined()
    expect(headers['accept-ch']).toBeUndefined()
    expect(headers['vary']).toBeUndefined()
    // The rest of the headers still apply
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
  })

  it.each(['/admin', '/admin/login', '/admin/collections/sermons/1'])(
    'is asked for on %s, for the admin theme',
    async (pathname) => {
      const headers = await headersFor('colomabible.org', pathname)

      expect(headers['critical-ch']).toBe('Sec-CH-Prefers-Color-Scheme')
      expect(headers['accept-ch']).toBe('Sec-CH-Prefers-Color-Scheme')
      expect(headers['vary']).toBe('Sec-CH-Prefers-Color-Scheme')
    },
  )

  // next.config.ts moves Payload's rule from every path to the admin's. A Payload upgrade that
  // changes the rule (another source, the hint in another rule) shows here.
  it('comes from one rule, for the admin', async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const hinted = rules.filter((rule) =>
      rule.headers.some(({ key }) => key.toLowerCase() === 'critical-ch'),
    )

    expect(hinted.map(({ source }) => source)).toEqual(['/admin/:path*'])
  })
})

// Every page loads the logo and the icons. Next.js' own default for the public folder, max-age=0,
// sent only when no rule sets Cache-Control, has the browser ask about each on every page load.
describe('Cache-Control on the logo and the icons', () => {
  const icons = [
    ...readdirSync('public/logo').map((file) => `/logo/${file}`),
    '/favicon.svg',
    '/favicon.ico',
    '/apple-touch-icon.png',
  ]

  it.each(icons)('keeps %s for a day', async (pathname) => {
    expect(existsSync(`public${pathname}`)).toBe(true)
    const headers = await headersFor('colomabible.org', pathname)

    expect(headers['cache-control']).toBe('public, max-age=86400, stale-while-revalidate=604800')
    // The security headers still apply
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
  })

  it('covers the logo the site and the admin show', () => {
    expect(icons).toEqual(expect.arrayContaining([logoSrc('navy'), logoSrc('white')]))
  })

  it.each([
    '/',
    '/about',
    '/admin',
    '/og-image.png',
    '/podcast.xml',
    '/pages-sitemap.xml',
    '/api/media/file/photo.webp',
    '/_next/static/chunks/main.js',
  ])('leaves %s to Next.js', async (pathname) => {
    expect((await headersFor('colomabible.org', pathname))['cache-control']).toBeUndefined()
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('X-Robots-Tag by hostname', () => {
  it.each([
    ['preview.colomabible.org', '/'],
    ['staging.colomabible.org', '/'],
    ['app-heedy36tgrl2q.azurewebsites.net', '/'],
    ['app-heedy36tgrl2q.azurewebsites.net', '/robots.txt'],
    ['preview.colomabible.org', '/sermons/some-sermon'],
    ['preview.colomabible.org', '/podcast.xml'],
    ['preview.colomabible.org', '/_next/static/chunks/main.js'],
    ['app-heedy36tgrl2q.azurewebsites.net:443', '/admin'],
    ['APP-HEEDY36TGRL2Q.AzureWebsites.net', '/'],
    ['localhost:3000', '/'],
    ['new.colomabible.org', '/'],
    ['colomabible.org.example.com', '/'],
    ['notcolomabible.org', '/'],
    ['wwwxcolomabible.org', '/'],
    ['colomabiblexorg', '/'],
    ['', '/'],
  ])('asks search engines not to index %s%s', async (host, pathname) => {
    expect((await headersFor(host, pathname))['x-robots-tag']).toBe('noindex')
  })

  // The launch: the headers don't depend on the address the site was built for
  it.each([
    ['colomabible.org', '/'],
    ['www.colomabible.org', '/'],
    ['colomabible.org:443', '/sermons/some-sermon'],
    ['WWW.ColomaBible.org', '/robots.txt'],
    ['www.colomabible.org', '/pages-sitemap.xml'],
  ])('leaves %s%s indexable', async (host, pathname) => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://preview.colomabible.org')
    const headers = await headersFor(host, pathname)

    expect(headers['x-robots-tag']).toBeUndefined()
    // The rest of the security headers don't depend on the host
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
  })
})

describe('X-Robots-Tag on a staging build', () => {
  it.each([
    ['staging.colomabible.org', '/'],
    ['staging.colomabible.org', '/admin'],
    ['colomabible.org', '/sermons/some-sermon'],
    ['app-staging-x.azurewebsites.net', '/podcast.xml'],
  ])('asks search engines not to index %s%s, whatever the host', async (host, pathname) => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    const headers = await headersFor(host, pathname)

    expect(headers['x-robots-tag']).toBe('noindex')
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
  })

  it.each([undefined, '', 'production', ' Production '])(
    'leaves the real domain indexable with SITE_ENVIRONMENT=%j, as src/utilities/siteEnvironment.ts reads it',
    async (value) => {
      vi.stubEnv('SITE_ENVIRONMENT', value)
      expect((await headersFor('colomabible.org', '/'))['x-robots-tag']).toBeUndefined()
    },
  )
})
