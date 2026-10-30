const SITE_URL =
  process.env.NEXT_PUBLIC_SERVER_URL ||
  process.env.VERCEL_PROJECT_PRODUCTION_URL ||
  'https://example.com'

// Until the SITE_URL variable gives the site its own domain, it's built for App Service's hostname,
// which search engines should leave alone (next.config.ts also sends X-Robots-Tag: noindex there)
const onAppServiceHost =
  URL.canParse(SITE_URL) && new URL(SITE_URL).hostname.endsWith('.azurewebsites.net')

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: SITE_URL,
  generateRobotsTxt: true,
  exclude: [
    '/posts-sitemap.xml',
    '/pages-sitemap.xml',
    '/sermons-sitemap.xml',
    '/bulletins-sitemap.xml',
    '/*',
    '/posts/*',
    '/sermons/*',
    '/bulletins/*',
  ],
  robotsTxtOptions: {
    policies: [
      {
        userAgent: '*',
        disallow: '/admin/*',
      },
    ],
    additionalSitemaps: [
      `${SITE_URL}/pages-sitemap.xml`,
      `${SITE_URL}/posts-sitemap.xml`,
      `${SITE_URL}/sermons-sitemap.xml`,
      `${SITE_URL}/bulletins-sitemap.xml`,
    ],
    // Replaces the whole file, so it doesn't point crawlers at the sitemaps either
    transformRobotsTxt: async (_config, robotsTxt) =>
      onAppServiceHost ? 'User-agent: *\nDisallow: /\n' : robotsTxt,
  },
}
