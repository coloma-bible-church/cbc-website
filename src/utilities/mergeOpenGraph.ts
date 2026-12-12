import type { Metadata } from 'next'
import { getServerSideURL } from './getURL'
import { SITE_NAME } from './siteName'

/** The picture a shared link shows when its page has none of its own */
export const DEFAULT_OG_IMAGE = '/og-image.png'

const defaultOpenGraph: Metadata['openGraph'] = {
  type: 'website',
  description: 'Coloma Bible Church in Coloma, Michigan.',
  images: [
    {
      url: `${getServerSideURL()}${DEFAULT_OG_IMAGE}`,
    },
  ],
  siteName: SITE_NAME,
  title: SITE_NAME,
}

export const mergeOpenGraph = (og?: Metadata['openGraph']): Metadata['openGraph'] => {
  return {
    ...defaultOpenGraph,
    ...og,
    images: og?.images ? og.images : defaultOpenGraph.images,
  }
}
