import type { Metadata } from 'next'

import React from 'react'

import { serviceName } from '@/components/Sermons/format'
import { SermonIndex } from '@/components/Sermons/SermonIndex'
import { getSermonFacets } from '@/sermons/queries'
import { SERVICES_LIST_PATH, servicePath } from '@/sermons/urls'
import { EMPTY } from '@/utilities/emptyStates'
import { pageMetadata } from '@/utilities/pageMetadata'

const TITLE = 'Sermons by service'

export default async function ServicesListPage() {
  // In the order of a Sunday
  const { services } = await getSermonFacets()
  const entries = services.map((service) => ({
    ...service,
    href: servicePath(service.value),
    name: serviceName(service.value) ?? service.value,
  }))

  return <SermonIndex empty={EMPTY.sermons} entries={entries} title={TITLE} />
}

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: 'Sermons from Sunday School and the worship services at Coloma Bible Church.',
  path: SERVICES_LIST_PATH,
})
