import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)
import { redirects } from './redirects'

const NEXT_PUBLIC_SERVER_URL =
  process.env.NEXT_PUBLIC_SERVER_URL || process.env.__NEXT_PRIVATE_ORIGIN || 'http://localhost:3000'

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
    // added later must allow all three.
    value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  },
]

const nextConfig: NextConfig = {
  // Self-contained server.js for App Service (see .github/workflows/deploy.yml)
  output: 'standalone',
  poweredByHeader: false,
  // Loaded by Node as they are: the speaker model's native runtime, and an MP3 decoder whose
  // WebAssembly is inside its JavaScript. The deploy copies the runtime's Linux binaries in.
  serverExternalPackages: ['onnxruntime-node', 'mpg123-decoder'],
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // App Service's own hostname serves the same pages as the real domain, so keep it out of
        // search results. Next matches the whole hostname, without its port.
        source: '/:path*',
        has: [{ type: 'host', value: '.+\\.azurewebsites\\.net' }],
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
    ]
  },
  // Temporarily required on Windows until Next.js fixes Turbopack Sass resolution.
  // See: https://github.com/vercel/next.js/issues/86431
  sassOptions: {
    loadPaths: ['./node_modules/@payloadcms/ui/dist/scss/'],
  },
  images: {
    localPatterns: [
      {
        pathname: '/api/media/file/**',
      },
    ],
    qualities: [75, 100],
    remotePatterns: [
      ...[NEXT_PUBLIC_SERVER_URL /* 'https://example.com' */].map((item) => {
        const url = new URL(item)

        return {
          hostname: url.hostname,
          protocol: url.protocol.replace(':', '') as 'http' | 'https',
        }
      }),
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
  redirects,
  turbopack: {
    root: path.resolve(dirname),
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
