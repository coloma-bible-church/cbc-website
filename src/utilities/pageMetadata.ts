import type { Metadata } from 'next'

import type { Media } from '@/payload-types'
import { getServerSideURL } from './getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from './mergeOpenGraph'
import { pageTitle } from './siteName'
import { curlyQuotes } from './typography'

/**
 * The full address of the picture a shared link shows: the image's size made for sharing, else
 * the image itself, else the site's own picture
 */
export function ogImageUrl(image?: Media | number | null): string {
  const picture = typeof image === 'object' ? image : undefined
  const path = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  return /^https?:\/\//.test(path) ? path : `${getServerSideURL()}${path}`
}

/** A page's title, description, canonical address and Open Graph tags */
export function pageMetadata({
  title,
  description,
  path,
  image,
  noindex,
}: {
  /** "Sermons", which becomes "Sermons | Coloma Bible Church"; none for the church's name alone */
  title?: string | null
  description?: string | null
  /** The page's own address, written the one way the site links to it */
  path: string
  /** The picture its links show when shared, from its "Search engines and sharing" tab */
  image?: Media | number | null
  /** Keeps the page out of search engines, while they still follow its links */
  noindex?: boolean
}): Metadata {
  const fullTitle = pageTitle(title)
  // Curled here for every page, as the page itself shows what was typed (curling twice is the same)
  const shown = description ? curlyQuotes(description) : undefined
  return {
    title: fullTitle,
    description: shown,
    alternates: { canonical: path },
    openGraph: mergeOpenGraph({
      title: fullTitle,
      // Without one of its own, a shared link says what the site is
      ...(shown ? { description: shown } : {}),
      url: path,
      images: [{ url: ogImageUrl(image) }],
    }),
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  }
}
