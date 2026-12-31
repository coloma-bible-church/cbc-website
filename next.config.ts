import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

// The church's real addresses, the only ones search engines are let in at. next-sitemap.config.cjs
// reads the same file, for robots.txt.
import searchHosts from './search-hosts.json'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const securityHeaders = [
  // Add includeSubDomains only once every colomabible.org subdomain serves HTTPS
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Only the site itself may frame its pages (Payload's live preview does)
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  {
    key: 'Content-Security-Policy',
    // Nothing uses plugins or <base>, and every form (the admin's included) posts to the site itself.
    // No frame-src: the site frames its own pages (live preview), Google's map in the footer and,
    // after a click, YouTube's player on Resources (https://www.youtube-nocookie.com). A frame-src
    // added later must allow all three. No img-src either: pages load Media's pictures straight
    // from the media storage account (MEDIA_PUBLIC_URL, src/media/publicUrl.ts), so an img-src
    // added later must allow its origin, https://st<unique>.blob.core.windows.net.
    value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  },
]

/**
 * The logo and the icons in public/, which every page loads. Browsers keep them for a day, and for
 * a week after that use the copy they have while they check for a new one in the background.
 * Without this they'd ask on every page load whether each had changed: Next.js' own default for the
 * public folder, max-age=0, which it sends only when no rule here sets Cache-Control. The addresses
 * stay the same when a file is replaced (the site's pages, the admin and the player's lock-screen
 * artwork name them), so a new logo reaches a returning visitor within a day or so
 * (src/components/Logo/Logo.tsx).
 */
const iconPaths = ['/logo/:file*', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']
const iconCaching = [
  { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
]

/**
 * FFmpeg's browser build, which cleans up recordings on an editor's device
 * (scripts/copy-browser-ffmpeg.mjs puts it in public/). Its version is in the address, so browsers
 * keep it for good. The wasm is already gzipped on disk, so it's labeled as such, and Next.js then
 * doesn't compress it again.
 */
const ffmpegHeaders = [
  {
    source: '/ffmpeg/:path*',
    headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
  },
  {
    source: '/ffmpeg/:version/ffmpeg-core.wasm',
    headers: [{ key: 'Content-Encoding', value: 'gzip' }],
  },
]

/**
 * Whether this is a build of the staging site: SITE_ENVIRONMENT set to anything but production, as
 * src/utilities/siteEnvironment.ts reads it at run time (the same rule, here so that the config loads
 * nothing from src). Next.js fixes the headers below when it builds, so the staging deploy builds
 * with SITE_ENVIRONMENT=staging.
 */
const buildsStaging = () => {
  const value = process.env.SITE_ENVIRONMENT?.trim().toLowerCase()
  return Boolean(value) && value !== 'production'
}

const nextConfig: NextConfig = {
  // Self-contained server.js for App Service (see .github/workflows/deploy.yml)
  output: 'standalone',
  env: {
    // Each build's own id, in front of every data cache key (src/utilities/cache.ts): the commit
    // and the time it was built, since a redeploy of one commit is a build of its own
    CACHE_GENERATION: `${(process.env.GITHUB_SHA ?? 'local').slice(0, 12)}-${Date.now().toString(36)}`,
  },
  poweredByHeader: false,
  // Loaded by Node as they are: the speaker model's native runtime, an MP3 decoder whose
  // WebAssembly is inside its JavaScript, and what draws the bulletins' previews: pdf.js and the
  // canvas it draws on, with its native binary. The deploy copies the voice runtime's Linux
  // binaries in, and checks that previews can be drawn (scripts/check-preview-runtime.mjs).
  serverExternalPackages: ['onnxruntime-node', 'mpg123-decoder', 'pdfjs-dist', '@napi-rs/canvas'],
  // Previews are drawn by a script run in a process of its own (src/bulletins/preview/render.ts),
  // which tracing can't see: the script itself, and pdf.js's files that it reads as a PDF needs
  // them (its standard fonts, character maps, WebAssembly decoders and color profile). The
  // packages it loads are named in render.ts, which tracing follows. Every route that saves or
  // runs jobs may draw a preview: Payload's API, and the check.
  outputFileTracingIncludes: {
    '/api/**': [
      './src/bulletins/preview/drawFirstPage.mjs',
      './node_modules/pdfjs-dist/{standard_fonts,cmaps,wasm,iccs}/**/*',
    ],
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      ...iconPaths.map((source) => ({ source, headers: iconCaching })),
      ...ffmpegHeaders,
      // The staging site stays out of search results whatever its hostname (docs/OPERATIONS.md,
      // "Staging")
      ...(buildsStaging()
        ? [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] }]
        : []),
      {
        // Every other hostname (preview., App Service's own, any new one) serves the same pages, so
        // keep it out of search results, whatever address the site was built for. Next matches this
        // against the whole hostname of the Host header, in lower case and without its port.
        source: '/:path*',
        missing: [{ type: 'host', value: `(${searchHosts.join('|').replaceAll('.', '\\.')})` }],
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
    ]
  },
  // Temporarily required on Windows until Next.js fixes Turbopack Sass resolution.
  // See: https://github.com/vercel/next.js/issues/86431
  sassOptions: {
    loadPaths: ['./node_modules/@payloadcms/ui/dist/scss/'],
  },
  // Next.js' image optimizer resizes only the photos built into the site (imported into the code,
  // which it always allows) and YouTube's thumbnails. Media's photos are shown as Payload stored
  // them, in the sizes it made (src/media/publicUrl.ts), so no address of the site's own, relative
  // or absolute, can make the server resize one: that took 1.6 to 10 seconds of its one core a
  // photo whenever the optimizer's cache was empty, as after every deploy.
  images: {
    localPatterns: [],
    qualities: [75, 100],
    remotePatterns: [
      // The Resources page's hymn thumbnails, fetched by the site's server (never the visitor's
      // browser) and only from YouTube's thumbnail folder
      { protocol: 'https', hostname: 'i.ytimg.com', pathname: '/vi/**' },
    ],
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  reactStrictMode: true,
  turbopack: {
    root: path.resolve(dirname),
  },
  experimental: {
    // An address no route matches gets the site's own 404 (src/app/global-not-found.tsx), not
    // Next's bare page: with two root layouts, the site's and the admin's, Next has none to put it in
    globalNotFound: true,
  },
}

const config = withPayload(nextConfig, { devBundleServerPackages: false })

// withPayload asks for the visitor's light or dark preference on every path, as a critical client
// hint (Critical-CH), and Chrome loads a new visitor's first page twice to send it. Only the admin
// reads it, to pick its theme (the site has one color scheme), so the admin alone asks for it.
// tests/int/securityHeaders.int.spec.ts fails if a Payload upgrade changes the rule.
const payloadHeaders = config.headers
config.headers = async () =>
  ((await payloadHeaders?.()) ?? []).map((rule) =>
    rule.source === '/:path*' && rule.headers.some(({ key }) => key === 'Critical-CH')
      ? { ...rule, source: '/admin/:path*' }
      : rule,
  )

export default config
