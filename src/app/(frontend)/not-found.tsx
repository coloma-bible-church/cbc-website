import type { Metadata } from 'next'

import React from 'react'

import { NotFoundContent } from '@/components/NotFound'
import { pageTitle } from '@/utilities/siteName'

const TITLE = pageTitle('Page not found')

/**
 * The site's 404 when a page under the site's layout calls notFound(), such as a sermon address with
 * no sermon. Next sends the 404 status with this file's metadata, but the page itself is drawn only
 * once its JavaScript runs, since React runs Next's not-found boundary in the browser and not on the
 * server. Drawn there, it would keep the title of the page that called notFound(), so the <title>
 * here names the tab.
 */
export default function NotFound() {
  return (
    <>
      <title>{TITLE}</title>
      <NotFoundContent />
    </>
  )
}

export const metadata: Metadata = {
  title: TITLE,
}
