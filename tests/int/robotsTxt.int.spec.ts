// @vitest-environment node
import { createRequire } from 'module'
import type { IConfig } from 'next-sitemap'
import { fileURLToPath } from 'url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const requireCjs = createRequire(import.meta.url)
const configPath = fileURLToPath(new URL('../../next-sitemap.config.cjs', import.meta.url))

/** next-sitemap's config as a build with this NEXT_PUBLIC_SERVER_URL would load it */
function loadSitemapConfig(serverUrl: string, siteEnvironment?: string): IConfig {
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', serverUrl)
  vi.stubEnv('SITE_ENVIRONMENT', siteEnvironment)
  // It reads the variable when it loads
  delete requireCjs.cache[configPath]
  return requireCjs(configPath) as IConfig
}

// What next-sitemap generates from the config before transforming it
const generatedRobotsTxt = `# *
User-agent: *
Disallow: /admin/*

# Host
Host: https://example.org

# Sitemaps
Sitemap: https://example.org/sitemap.xml
`

async function robotsTxtFor(serverUrl: string, siteEnvironment?: string): Promise<string> {
  const config = loadSitemapConfig(serverUrl, siteEnvironment)
  const transform = config.robotsTxtOptions?.transformRobotsTxt
  return transform ? transform(config, generatedRobotsTxt) : generatedRobotsTxt
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('robots.txt', () => {
  it.each([
    'https://preview.colomabible.org',
    'https://staging.colomabible.org',
    'https://app-heedy36tgrl2q.azurewebsites.net',
    'https://App-X.AzureWebsites.net/',
    'http://localhost:3000',
    'https://colomabible.org.example.com',
    'https://notcolomabible.org',
    'https://new.colomabible.org',
    'not an address',
  ])('disallows everything, and lists no sitemaps, for a build on %s', async (serverUrl) => {
    expect(await robotsTxtFor(serverUrl)).toBe('User-agent: *\nDisallow: /\n')
  })

  // Launch: setting SITE_URL to either of these and redeploying is all it takes
  it.each(['https://colomabible.org', 'https://www.colomabible.org'])(
    'keeps only the admin out, and links the sitemaps, for a build on %s',
    async (serverUrl) => {
      const config = loadSitemapConfig(serverUrl)

      expect(await robotsTxtFor(serverUrl)).toBe(generatedRobotsTxt)
      expect(config.siteUrl).toBe(serverUrl)
      expect(config.robotsTxtOptions?.policies).toEqual([{ userAgent: '*', disallow: '/admin/*' }])
      expect(config.robotsTxtOptions?.additionalSitemaps).toEqual([
        `${serverUrl}/pages-sitemap.xml`,
        `${serverUrl}/sermons-sitemap.xml`,
      ])
    },
  )
})

describe('robots.txt on the staging site', () => {
  it.each([
    ['https://staging.colomabible.org', 'staging'],
    ['https://staging.colomabible.org', 'STAGING'],
    ['https://app-staging-x.azurewebsites.net', 'staging'],
  ])('disallows everything for a build on %s with SITE_ENVIRONMENT=%s', async (serverUrl, env) => {
    expect(await robotsTxtFor(serverUrl, env)).toBe('User-agent: *\nDisallow: /\n')
  })

  it.each([undefined, 'production'])(
    'keeps the real domain open with SITE_ENVIRONMENT=%j',
    async (env) => {
      expect(await robotsTxtFor('https://colomabible.org', env)).toBe(generatedRobotsTxt)
    },
  )
})
