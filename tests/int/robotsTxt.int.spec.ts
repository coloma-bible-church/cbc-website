// @vitest-environment node
import { createRequire } from 'module'
import type { IConfig } from 'next-sitemap'
import { fileURLToPath } from 'url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const requireCjs = createRequire(import.meta.url)
const configPath = fileURLToPath(new URL('../../next-sitemap.config.cjs', import.meta.url))

/** next-sitemap's config as a build with this NEXT_PUBLIC_SERVER_URL would load it */
function loadSitemapConfig(serverUrl: string): IConfig {
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', serverUrl)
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

async function robotsTxtFor(serverUrl: string): Promise<string> {
  const config = loadSitemapConfig(serverUrl)
  const transform = config.robotsTxtOptions?.transformRobotsTxt
  return transform ? transform(config, generatedRobotsTxt) : generatedRobotsTxt
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('robots.txt', () => {
  it.each(['https://app-heedy36tgrl2q.azurewebsites.net', 'https://App-X.AzureWebsites.net/'])(
    'disallows everything, and lists no sitemaps, for a build on %s',
    async (serverUrl) => {
      expect(await robotsTxtFor(serverUrl)).toBe('User-agent: *\nDisallow: /\n')
    },
  )

  it.each([
    'https://colomabible.org',
    'http://localhost:3000',
    'https://azurewebsites.net.example.com',
  ])('keeps only the admin out for a build on %s', async (serverUrl) => {
    const config = loadSitemapConfig(serverUrl)

    expect(await robotsTxtFor(serverUrl)).toBe(generatedRobotsTxt)
    expect(config.robotsTxtOptions?.policies).toEqual([{ userAgent: '*', disallow: '/admin/*' }])
    expect(config.robotsTxtOptions?.additionalSitemaps).toEqual([
      `${serverUrl}/pages-sitemap.xml`,
      `${serverUrl}/posts-sitemap.xml`,
      `${serverUrl}/sermons-sitemap.xml`,
      `${serverUrl}/bulletins-sitemap.xml`,
    ])
  })
})
