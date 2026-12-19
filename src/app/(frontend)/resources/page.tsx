import type { Metadata } from 'next'

import { Resources } from '@/ResourcesPage/Component'
import { getResourcesPage, withResourcesDefaults } from '@/ResourcesPage/data'
import { RESOURCES_DESCRIPTION } from '@/ResourcesPage/defaults'
import { pageMetadata } from '@/utilities/pageMetadata'

// Only a full build (pnpm build) uses this, to make the page again hourly. The deploy's build
// (build:ci) is compile-only and prerenders nothing, so each visit makes the page; what's cached is
// what it reads (src/ResourcesPage/data.ts), refreshed when that changes.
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
