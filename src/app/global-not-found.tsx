import type { Metadata } from 'next'

import React from 'react'

import { NotFoundContent } from '@/components/NotFound'
import { pageTitle } from '@/utilities/siteName'

import SiteLayout from './(frontend)/layout'

/**
 * The site's 404 for an address no route matches, such as /about/x or an old site's address with
 * more than one part. The site has two root layouts, its own and the admin's, so Next has no layout
 * to put such a page in and renders this one on its own (experimental.globalNotFound in
 * next.config.ts). It's the site's layout around the same 404 as (frontend)/not-found.tsx.
 */
export default function GlobalNotFound() {
  return (
    <SiteLayout>
      <NotFoundContent />
    </SiteLayout>
  )
}

// The layout's own metadata applies only to its pages. Next adds noindex to every 404.
export const metadata: Metadata = {
  title: pageTitle('Page not found'),
}
