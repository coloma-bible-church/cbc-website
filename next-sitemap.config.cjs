// The site's own address, by the rule of getServerSideURL (src/utilities/getURL.ts). The sitemap
// command loads this file on its own, as CommonJS, so it can't use the site's TypeScript.
const SITE_URL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

// Until the SITE_URL variable gives the site its own domain, it's built for App Service's hostname,
// which search engines should leave alone (next.config.ts also sends X-Robots-Tag: noindex there)
const onAppServiceHost =
  URL.canParse(SITE_URL) && new URL(SITE_URL).hostname.endsWith('.azurewebsites.net')

// The staging site, whatever its address: SITE_ENVIRONMENT set to anything but production, as
// src/utilities/siteEnvironment.ts reads it (docs/OPERATIONS.md, "Staging")
const siteEnvironment = process.env.SITE_ENVIRONMENT?.trim().toLowerCase()
const buildsStaging = Boolean(siteEnvironment) && siteEnvironment !== 'production'

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: SITE_URL,
  generateRobotsTxt: true,
  exclude: ['/pages-sitemap.xml', '/sermons-sitemap.xml', '/*', '/sermons/*'],
  robotsTxtOptions: {
    policies: [
      {
        userAgent: '*',
        disallow: '/admin/*',
      },
    ],
    additionalSitemaps: [`${SITE_URL}/pages-sitemap.xml`, `${SITE_URL}/sermons-sitemap.xml`],
    // Replaces the whole file, so it doesn't point crawlers at the sitemaps either
    transformRobotsTxt: async (_config, robotsTxt) =>
      onAppServiceHost || buildsStaging ? 'User-agent: *\nDisallow: /\n' : robotsTxt,
  },
}
