import type { Metadata } from 'next'

import React from 'react'

import { sermonMetadata } from '@/components/Sermons/format'
import { SermonIndex } from '@/components/Sermons/SermonIndex'
import { getSermonFacets } from '@/sermons/queries'
import { SERIES_LIST_PATH, seriesPath } from '@/sermons/urls'

const TITLE = 'Sermons by series'

export default async function SeriesListPage() {
  const { series } = await getSermonFacets()
  // The current series first
  const entries = [...series]
    .sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest))
    .map((entry) => ({ ...entry, href: seriesPath(entry), name: entry.title }))

  return <SermonIndex empty="No series yet." entries={entries} title={TITLE} />
}

export const metadata: Metadata = sermonMetadata({
  title: TITLE,
  description: 'The sermon series preached at Coloma Bible Church, the latest first.',
  path: SERIES_LIST_PATH,
})
