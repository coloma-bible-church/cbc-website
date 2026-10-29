import type { Metadata } from 'next'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import React from 'react'

import { sermonMetadata } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'
import { SermonList } from '@/components/Sermons/SermonList'
import { getSermonFacets, getSermons, sermonListPath } from '@/sermons/queries'
import { SERVICES } from '@/sermons/services'
import { SERVICES_LIST_PATH, servicePath } from '@/sermons/urls'

// Each service has a page, even before it has sermons; any other address is not found
export const dynamicParams = false

export function generateStaticParams() {
  return SERVICES.map(({ value }) => ({ service: value }))
}

type Args = {
  params: Promise<{
    service?: string
  }>
}

const findService = async (params: Args['params']) => {
  const { service } = await params
  return SERVICES.find(({ value }) => value === service)
}

export default async function ServicePage({ params }: Args) {
  const service = await findService(params)
  if (!service) notFound()

  // The same cached list as the first page of /sermons?service=…
  const sermons = await getSermons({ page: 1, service: service.value })

  return (
    <article className="pt-24 pb-24">
      <HeaderTheme />

      <div className="container">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
          <Link className="hover:underline" href="/sermons">
            Sermons
          </Link>
          <span aria-hidden="true"> / </span>
          <Link className="hover:underline" href={SERVICES_LIST_PATH}>
            Services
          </Link>
        </nav>

        <header className="mb-12">
          <p className="text-sm uppercase text-muted-foreground">Service</p>
          <h1 className="mt-1 mb-4 text-3xl font-semibold md:text-5xl">{service.label}</h1>
        </header>

        <h2 className="mb-4 text-2xl font-semibold">
          {!sermons.totalDocs
            ? 'No sermons yet'
            : sermons.totalDocs > sermons.docs.length
              ? 'Latest sermons'
              : 'Sermons'}
        </h2>
        {sermons.docs.length > 0 && (
          <SermonList headingLevel="h3" hide="service" sermons={sermons.docs} />
        )}
        {sermons.totalDocs > sermons.docs.length && (
          <p className="mt-6">
            <Link className="underline" href={sermonListPath({ service: service.value })}>
              See all {sermons.totalDocs} sermons from this service
            </Link>
          </p>
        )}
      </div>
    </article>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const service = await findService(params)
  if (!service) return {}

  const { services } = await getSermonFacets()
  return sermonMetadata({
    title: `${service.label} sermons`,
    description: `${service.label} sermons at Coloma Bible Church, newest first`,
    path: servicePath(service.value),
    // Until it has sermons, there's nothing on the page to find
    noindex: !services.some(({ value }) => value === service.value),
  })
}
