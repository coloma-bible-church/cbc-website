import type { Metadata } from 'next'

import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { sermonMetadata } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'
import { SermonFilters } from '@/components/Sermons/SermonFilters'
import { SermonList } from '@/components/Sermons/SermonList'
import { SermonPagination } from '@/components/Sermons/SermonPagination'
import { SermonSort } from '@/components/Sermons/SermonSort'
import { formatPassage } from '@/sermons/bible'
import {
  getSermonFacets,
  getSermons,
  isFiltered,
  parseSermonQuery,
  SERMONS_PER_PAGE,
  sermonListPath,
  withoutEmptyParams,
  type SermonQuery,
  type SermonResults,
} from '@/sermons/queries'
import { SERIES_LIST_PATH, SERVICES_LIST_PATH, SPEAKERS_LIST_PATH } from '@/sermons/urls'

type Args = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// "12 sermons on John 3:16", "40 sermons matching “grace” (showing 1–20)"
function summary(query: SermonQuery, { docs, page, totalDocs }: SermonResults): string {
  if (!totalDocs) return isFiltered(query) ? 'No sermons match this search.' : 'No sermons yet.'
  let text = `${totalDocs} ${totalDocs === 1 ? 'sermon' : 'sermons'}`
  if (query.reference) {
    text += ` on ${formatPassage(query.reference)}`
    if (query.text) text += ` or mentioning “${query.q}”`
  } else if (query.text) {
    text += ` matching “${query.q}”`
  }
  if (docs.length && totalDocs > docs.length) {
    const first = (page - 1) * SERMONS_PER_PAGE + 1
    text += ` (showing ${first}–${first + docs.length - 1})`
  }
  return text
}

export default async function SermonsPage({ searchParams }: Args) {
  const params = await searchParams
  // A search sent without JavaScript has every field in its address, filled in or not
  const clean = withoutEmptyParams(params)
  if (clean) permanentRedirect(clean)

  const query = parseSermonQuery(params)
  const facets = await getSermonFacets()
  const results = await getSermons(query)

  return (
    <div className="pt-24 pb-24">
      <HeaderTheme />
      <div className="container">
        <div className="prose dark:prose-invert max-w-none mb-8">
          <h1>Sermons</h1>
          <nav aria-label="Browse sermons">
            Browse by <Link href={SERIES_LIST_PATH}>series</Link>,{' '}
            <Link href={SPEAKERS_LIST_PATH}>speaker</Link> or{' '}
            <Link href={SERVICES_LIST_PATH}>service</Link>
          </nav>
        </div>

        <SermonFilters facets={facets} query={query} />

        <div className="mt-10 mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <p className="text-sm text-muted-foreground" role="status">
            {summary(query, results)}
          </p>
          {results.totalDocs > 1 && <SermonSort query={query} />}
        </div>

        {results.docs.length > 0 ? (
          <SermonList sermons={results.docs} />
        ) : (
          results.totalDocs > 0 && (
            <p>
              There are no more sermons after page {results.totalPages}.{' '}
              <Link className="underline" href={sermonListPath(query)}>
                Back to the first page
              </Link>
            </p>
          )
        )}
        {!results.totalDocs && isFiltered(query) && (
          <p>
            Try fewer filters, or{' '}
            <Link className="underline" href="/sermons">
              see all sermons
            </Link>
            .
          </p>
        )}

        <SermonPagination page={results.page} query={query} totalPages={results.totalPages} />
      </div>
    </div>
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const query = parseSermonQuery(await searchParams)
  return sermonMetadata({
    title: query.reference ? `Sermons on ${formatPassage(query.reference)}` : 'Sermons',
    description:
      'Listen to sermons preached at Coloma Bible Church, by series, speaker or passage.',
    // The page's own address, written the one way the site links to it
    path: sermonListPath(query, query.page),
    // Searches and filtered lists are endless variations of this page, and oldest first lists the
    // same sermons
    noindex: isFiltered(query) || query.sort === 'oldest',
  })
}
