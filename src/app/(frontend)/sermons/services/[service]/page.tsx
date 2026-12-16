import type { Metadata } from 'next'

import { notFound } from 'next/navigation'
import React from 'react'

import {
  SermonGroup,
  sermonGroupMetadata,
  sermonGroupQuery,
} from '@/components/Sermons/SermonGroup'
import type { SearchParams } from '@/sermons/queries'
import { SERVICES } from '@/sermons/services'
import { SERVICES_LIST_PATH, servicePath } from '@/sermons/urls'

const LABEL = 'Service'

type Args = {
  params: Promise<{ service?: string }>
  searchParams: Promise<SearchParams>
}

// Each service has a page, even before it has sermons; any other address is not found
const findService = async (params: Args['params']) => {
  const { service } = await params
  return SERVICES.find(({ value }) => value === service)
}

export default async function ServicePage({ params, searchParams }: Args) {
  const service = await findService(params)
  if (!service) notFound()

  const path = servicePath(service.value)
  return (
    <SermonGroup
      breadcrumb={{ href: SERVICES_LIST_PATH, label: 'Services' }}
      filter={{ service: service.value }}
      hide="service"
      label={LABEL}
      name={service.label}
      path={path}
      query={await sermonGroupQuery(searchParams, path)}
    />
  )
}

export async function generateMetadata({ params, searchParams }: Args): Promise<Metadata> {
  const service = await findService(params)
  if (!service) return {}

  return sermonGroupMetadata({
    description: `${service.label} sermons at Coloma Bible Church, newest first.`,
    filter: { service: service.value },
    label: LABEL,
    name: service.label,
    path: servicePath(service.value),
    searchParams,
  })
}
