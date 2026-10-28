// @vitest-environment node
import type { IncomingMessage } from 'http'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { describe, expect, it } from 'vitest'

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

describe('X-Robots-Tag on the App Service hostname', () => {
  it.each([
    ['app-heedy36tgrl2q.azurewebsites.net', '/'],
    ['app-heedy36tgrl2q.azurewebsites.net', '/robots.txt'],
    ['app-heedy36tgrl2q.azurewebsites.net', '/sermons/some-sermon'],
    ['app-heedy36tgrl2q.azurewebsites.net', '/podcast.xml'],
    ['app-heedy36tgrl2q.azurewebsites.net:443', '/admin'],
    ['APP-HEEDY36TGRL2Q.AzureWebsites.net', '/'],
  ])('asks search engines not to index %s%s', async (host, pathname) => {
    expect((await headersFor(host, pathname))['x-robots-tag']).toBe('noindex')
  })

  it.each([
    'colomabible.org',
    'www.colomabible.org',
    'localhost:3000',
    'azurewebsites.net',
    'notazurewebsites.net',
    'app.azurewebsites.net.example.com',
  ])('leaves %s indexable', async (host) => {
    const headers = await headersFor(host, '/')

    expect(headers['x-robots-tag']).toBeUndefined()
    // The rest of the security headers don't depend on the host
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
  })
})
