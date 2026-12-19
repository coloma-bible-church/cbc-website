import type { Metadata } from 'next'

import { cn } from '@/utilities/ui'
import { Manrope, Poppins } from 'next/font/google'
import React from 'react'

import { AdminBar } from '@/components/AdminBar'
import { Footer } from '@/Footer/Component'
import { Header } from '@/Header/Component'
import { NowPlaying } from '@/components/Sermons/NowPlaying'
import { SkipToPlayer } from '@/components/Sermons/SkipToPlayer'
import { StagingBanner } from '@/components/StagingBanner'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { SITE_NAME } from '@/utilities/siteName'
import { draftMode } from 'next/headers'

import './globals.css'
import { getServerSideURL } from '@/utilities/getURL'
import { isStaging } from '@/utilities/siteEnvironment'

// Headings, the menu and buttons: SemiBold, and Thin for the big section words
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['100', '600'],
  display: 'swap',
  variable: '--font-poppins',
})

// Everything people read: a variable font, so every weight from Regular to Bold
const manrope = Manrope({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-manrope',
})

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { isEnabled } = await draftMode()

  return (
    // One color scheme, the design's, whatever the visitor's device prefers
    <html className={cn(poppins.variable, manrope.variable)} data-theme="light" lang="en">
      <head>
        <link href="/favicon.ico" rel="icon" sizes="32x32" />
        <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
        <link href="/apple-touch-icon.png" rel="apple-touch-icon" />
      </head>
      <body>
        <a
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:bg-white focus:px-4 focus:py-3 focus:font-heading focus:font-semibold focus:text-navy"
          href="#main-content"
        >
          Skip to main content
        </a>
        <SkipToPlayer />
        <StagingBanner />
        {/* Only while previewing drafts, for its "Exit preview mode". Anywhere else it would only
            ask the server who's signed in (/api/users/me) on every page, for every visitor. */}
        {isEnabled && <AdminBar adminBarProps={{ preview: true }} />}

        <Header />
        <main className="flex-1 focus:outline-none" id="main-content" tabIndex={-1}>
          {children}
        </main>
        <Footer />
        {/* Last, so at the very end of the page it sits under the footer rather than over it */}
        <NowPlaying />
      </body>
    </html>
  )
}

export const metadata: Metadata = {
  metadataBase: new URL(getServerSideURL()),
  // Each page's own title already ends "| Coloma Bible Church" (see pageTitle)
  title: SITE_NAME,
  openGraph: mergeOpenGraph(),
  twitter: {
    card: 'summary_large_image',
  },
  // The staging site's pages ask search engines to leave them alone, besides its X-Robots-Tag
  // header and robots.txt, which its build sets (next.config.ts, next-sitemap.config.cjs)
  ...(isStaging() ? { robots: { index: false, follow: false } } : {}),
}
