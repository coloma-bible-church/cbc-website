import type { Metadata } from 'next'

import { Resources } from '@/ResourcesPage/Component'
import { getResourcesPage, withResourcesDefaults } from '@/ResourcesPage/data'
import { RESOURCES_DESCRIPTION } from '@/ResourcesPage/defaults'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'

// Each part of the page is cached and refreshed when it changes (src/ResourcesPage/data.ts); this
// is only the safety net
export const revalidate = 3600

export default Resources

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = withResourcesDefaults(await getResourcesPage())
  const description = meta?.description?.trim() || RESOURCES_DESCRIPTION
  const picture = typeof meta?.image === 'object' ? meta.image : undefined
  const imagePath = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  const imageUrl = /^https?:\/\//.test(imagePath) ? imagePath : `${getServerSideURL()}${imagePath}`

  return {
    title: 'Resources | Coloma Bible Church',
    description,
    alternates: { canonical: '/resources' },
    openGraph: mergeOpenGraph({
      title: 'Resources | Coloma Bible Church',
      description,
      url: '/resources',
      images: [{ url: imageUrl }],
    }),
  }
}
