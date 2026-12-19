// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { IConfig } from 'next-sitemap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getServerSideURL } from '@/utilities/getURL'

// A page's published copy, as the cached list gives it, without a database
vi.mock('@/collections/Pages/queries', () => ({
  getPublishedPages: async () => [{ slug: 'visit', updatedAt: '2026-11-02T15:04:05.000Z' }],
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

/** Each entry's address and the lastmod it gives, if any */
const entries = (xml: string) =>
  [...xml.matchAll(/<url>(.*?)<\/url>/g)].map(([, url]) => ({
    loc: /<loc>([^<]*)<\/loc>/.exec(url)?.[1],
    lastmod: /<lastmod>([^<]*)<\/lastmod>/.exec(url)?.[1],
  }))

describe('the pages sitemap', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-19T17:00:00Z'))
  })

  it('dates only the pages in Pages, by when each last changed', async () => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://colomabible.org')
    const { GET } = await import('@/app/(frontend)/(sitemaps)/pages-sitemap.xml/route')
    const xml = await (await GET()).text()

    expect(entries(xml)).toEqual([
      ...['', '/about', '/resources', '/contact', '/search', '/bulletins', '/events'].map(
        (path) => ({ loc: `https://colomabible.org${path || '/'}`, lastmod: undefined }),
      ),
      { loc: 'https://colomabible.org/visit', lastmod: '2026-11-02T15:04:05.000Z' },
      ...[
        '/events/2026',
        '/events/2027',
        '/events/2026/12',
        '/events/2027/01',
        '/events/2027/02',
        '/events/2027/03',
      ].map((path) => ({ loc: `https://colomabible.org${path}`, lastmod: undefined })),
    ])
    // Not the time of the request, which told search engines every page had just changed
    expect(xml).not.toContain('2026-12-19')
  })

  it('lists the addresses under the site’s own, as everything else does', async () => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', undefined)
    const { GET } = await import('@/app/(frontend)/(sitemaps)/pages-sitemap.xml/route')
    const locs = entries(await (await GET()).text()).map(({ loc }) => loc)

    expect(locs[0]).toBe(`${getServerSideURL()}/`)
    expect(locs.every((loc) => loc?.startsWith('http://localhost:3000/'))).toBe(true)
  })
})

describe('the site’s own address', () => {
  it('is NEXT_PUBLIC_SERVER_URL, or http://localhost:3000 without it', () => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://staging.colomabible.org')
    expect(getServerSideURL()).toBe('https://staging.colomabible.org')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '')
    expect(getServerSideURL()).toBe('http://localhost:3000')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', undefined)
    expect(getServerSideURL()).toBe('http://localhost:3000')
  })

  it('is the same in next-sitemap’s config, which robots.txt and the sitemap index use', () => {
    const requireCjs = createRequire(import.meta.url)
    const configPath = path.resolve(process.cwd(), 'next-sitemap.config.cjs')
    const siteUrl = (value: string | undefined) => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', value)
      // It reads the variable when it loads
      delete requireCjs.cache[configPath]
      return (requireCjs(configPath) as IConfig).siteUrl
    }

    for (const value of ['https://colomabible.org', '', undefined]) {
      expect(siteUrl(value)).toBe(getServerSideURL())
    }
  })

  // One way to work it out (src/utilities/getURL.ts), with next-sitemap.config.cjs's copy the one
  // exception. Vercel's variables are a leftover from Payload's template: the site runs on App Service.
  it('is read from the environment only in src/utilities/getURL.ts', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return files(full)
        return /\.(ts|tsx|mts|mjs|cjs|js)$/.test(entry.name) ? [full] : []
      })
    const readers = files(path.resolve(process.cwd(), 'src'))
      .filter((file) =>
        /process\.env\.NEXT_PUBLIC_SERVER_URL|VERCEL_/.test(readFileSync(file, 'utf8')),
      )
      .map((file) => path.relative(process.cwd(), file).replaceAll('\\', '/'))

    expect(readers).toEqual(['src/utilities/getURL.ts'])
  })
})
