import type { Metadata } from 'next'

import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { sermonMetadata } from '@/components/Sermons/format'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { SERMONS_COPY } from '@/components/Sermons/copy'
import { LiveResults, LiveSearchProvider } from '@/components/Sermons/LiveResults'
import { SermonCard } from '@/components/Sermons/SermonCard'
import { SermonFilters } from '@/components/Sermons/SermonFilters'
import { SermonList } from '@/components/Sermons/SermonList'
import { SermonPagination } from '@/components/Sermons/SermonPagination'
import { SermonSort } from '@/components/Sermons/SermonSort'
// Photo: "Person standing behind a podium with a Bible" by Pavel Danilyuk on Pexels, a stand-in until
// the church's own photos are ready: https://www.pexels.com/photo/person-standing-behind-a-podium-with-a-bible-8815042/
// Pexels License (free to use, no attribution required): https://www.pexels.com/license/
// Downloaded 2026-12-11, resized to 2400px wide.
import heroImage from '@/assets/hero-sermons.jpg'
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

  // The newest sermon, on the first page in the default order. Searches and later pages go straight to results.
  const latest =
    isFiltered(query) || query.page > 1 || query.sort === 'oldest'
      ? undefined
      : (await getSermons({ page: 1 })).docs[0]

  return (
    <>
      <Hero
        align="center"
        heading={
          <>
            <span className="sr-only">{SERMONS_COPY.heroHeadingHidden}</span>
            {SERMONS_COPY.heroHeading}
          </>
        }
        image={heroImage}
        imageAlt=""
        short
      />

      {latest && (
        <Section
          aria-labelledby="latest-sermon"
          band="navy"
          className="pt-10 pb-8 md:pt-[4.25rem]"
          innerClassName="flex flex-col items-center text-center"
          spaced={false}
        >
          <h2 className="text-h2 font-heading font-semibold text-band-heading" id="latest-sermon">
            {SERMONS_COPY.latestHeading}
          </h2>
          <p className="mt-3 text-body">{SERMONS_COPY.latestIntro}</p>
          <div className="mt-6">
            <SermonCard featured headingLevel="h3" sermon={latest} />
          </div>
        </Section>
      )}

      <Section
        aria-labelledby="sermon-archive"
        band="off-white"
        className="pt-12 pb-14"
        spaced={false}
      >
        <div className="mx-auto max-w-[58rem]">
          <div className="mb-6 text-center">
            <h2
              className="text-h2 font-heading font-semibold text-band-heading"
              id="sermon-archive"
            >
              {SERMONS_COPY.archiveHeading}
            </h2>
            <nav aria-label="Browse sermons" className="mt-3">
              Browse by{' '}
              <Link className="underline hover:no-underline" href={SERIES_LIST_PATH}>
                series
              </Link>
              ,{' '}
              <Link className="underline hover:no-underline" href={SPEAKERS_LIST_PATH}>
                speaker
              </Link>{' '}
              or{' '}
              <Link className="underline hover:no-underline" href={SERVICES_LIST_PATH}>
                service
              </Link>
            </nav>
          </div>

          <LiveSearchProvider>
            <SermonFilters facets={facets} query={query} />
            {/* The count is announced, so it stays outside the busy part */}
            <div className="mt-8 mb-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <p className="text-sm" role="status">
                {summary(query, results)}
              </p>
              {results.totalDocs > 1 && <SermonSort query={query} />}
            </div>

            <LiveResults>
              {results.docs.length > 0 ? (
                <SermonList headingLevel="h3" sermons={results.docs} />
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
            </LiveResults>
          </LiveSearchProvider>
        </div>
      </Section>
    </>
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const query = parseSermonQuery(await searchParams)
  const title = query.reference ? `Sermons on ${formatPassage(query.reference)}` : 'Sermons'
  return sermonMetadata({
    // Each page of the list has its own title, as the bulletins' do
    title: query.page > 1 ? `${title}, page ${query.page}` : title,
    description:
      'Listen to sermons preached at Coloma Bible Church, by series, speaker or passage.',
    // The page's own address, written the one way the site links to it
    path: sermonListPath(query, query.page),
    // Searches and filtered lists are endless variations of this page, and oldest first lists the
    // same sermons
    noindex: isFiltered(query) || query.sort === 'oldest',
  })
}
