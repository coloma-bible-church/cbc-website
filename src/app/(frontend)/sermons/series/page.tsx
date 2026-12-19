import type { Metadata } from 'next'
import { permanentRedirect } from 'next/navigation'

import React from 'react'

import { indexOrder, SermonIndex, sortEntries } from '@/components/Sermons/SermonIndex'
import { getSermonFacets, withoutEmptyParams, type SearchParams } from '@/sermons/queries'
import { SERIES_LIST_PATH, seriesPath } from '@/sermons/urls'
import { EMPTY } from '@/utilities/emptyStates'
import { pageMetadata } from '@/utilities/pageMetadata'

const TITLE = 'Sermons by series'

type Args = { searchParams?: Promise<SearchParams> }

export default async function SeriesListPage({ searchParams }: Args = {}) {
  const params = (await searchParams) ?? {}
  const clean = withoutEmptyParams(params, SERIES_LIST_PATH)
  if (clean) permanentRedirect(clean)

  // The current series first, unless asked for A–Z
  const order = indexOrder(params)
  const { series } = await getSermonFacets()
  const entries = sortEntries(
    series.map((entry) => ({ ...entry, href: seriesPath(entry), name: entry.title })),
    order,
  )

  return (
    <SermonIndex
      empty={EMPTY.series}
      entries={entries}
      sort={{ order, path: SERIES_LIST_PATH }}
      title={TITLE}
    />
  )
}

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: 'The sermon series preached at Coloma Bible Church, the latest first.',
  path: SERIES_LIST_PATH,
})
