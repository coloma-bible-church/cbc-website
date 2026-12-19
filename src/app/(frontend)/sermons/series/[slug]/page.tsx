import type { Metadata } from 'next'

import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { summarize } from '@/components/Sermons/format'
import {
  SermonGroup,
  sermonGroupMetadata,
  sermonGroupQuery,
} from '@/components/Sermons/SermonGroup'
import { getSeries, type SearchParams } from '@/sermons/queries'
import { SERIES_LIST_PATH, seriesPath } from '@/sermons/urls'
import { decodeSlug } from '@/utilities/decodeSlug'

const LABEL = 'Sermon series'

type Args = {
  params: Promise<{ slug?: string }>
  searchParams: Promise<SearchParams>
}

// The page and its metadata share one lookup, which for an unknown slug reaches the database.
// Decoded to support slugs with special characters; an address that can't be decoded is no one's.
const querySeries = cache(async (raw = '') => {
  const slug = decodeSlug(raw)
  return slug === null ? null : getSeries(slug)
})

export default async function SeriesPage({ params, searchParams }: Args) {
  const series = await querySeries((await params).slug)
  if (!series) notFound()

  const path = seriesPath(series)
  return (
    <SermonGroup
      breadcrumb={{ href: SERIES_LIST_PATH, label: 'Series' }}
      description={series.description}
      filter={{ series: series.slug }}
      hide="series"
      image={{ resource: series.image, shape: 'wide' }}
      label={LABEL}
      name={series.title}
      path={path}
      query={await sermonGroupQuery(searchParams, path)}
    />
  )
}

export async function generateMetadata({ params, searchParams }: Args): Promise<Metadata> {
  const series = await querySeries((await params).slug)
  if (!series) return {}

  return sermonGroupMetadata({
    description: series.description
      ? summarize(series.description)
      : 'A sermon series at Coloma Bible Church.',
    filter: { series: series.slug },
    label: LABEL,
    name: series.title,
    path: seriesPath(series),
    searchParams,
  })
}
