import type { Metadata } from 'next'

import { Resources } from '@/ResourcesPage/Component'
import { getResourcesPage, withResourcesDefaults } from '@/ResourcesPage/data'
import { RESOURCES_DESCRIPTION } from '@/ResourcesPage/defaults'
import { pageMetadata } from '@/utilities/pageMetadata'

// Each part of the page is cached and refreshed when it changes (src/ResourcesPage/data.ts); this
// is only the safety net
export const revalidate = 3600

export default Resources

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = withResourcesDefaults(await getResourcesPage())
  return pageMetadata({
    title: 'Resources',
    description: meta?.description?.trim() || RESOURCES_DESCRIPTION,
    path: '/resources',
    image: meta?.image,
  })
}
