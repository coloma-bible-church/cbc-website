import type { Metadata } from 'next'

import { draftMode } from 'next/headers'
import Link from '@/components/Link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import { PastLastPage } from '@/components/PastLastPage'
import { Section } from '@/components/Section'
import { LiveResults, LiveSearchProvider } from '@/components/Sermons/LiveResults'
import { SermonCard } from '@/components/Sermons/SermonCard'
import { SermonFilters } from '@/components/Sermons/SermonFilters'
import { SermonList } from '@/components/Sermons/SermonList'
import { SermonPagination } from '@/components/Sermons/SermonPagination'
import { listTitle, SermonSort } from '@/components/Sermons/SermonSort'
import { bookByCode, formatPassage } from '@/sermons/bible'
import {
  getLatestSermon,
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
import { SERVICES } from '@/sermons/services'
import { SERIES_LIST_PATH, SERVICES_LIST_PATH, SPEAKERS_LIST_PATH } from '@/sermons/urls'
import { SermonsHero } from '@/SermonsPage/components/SermonsHero'
import { getSermonsContent, getSermonsPage, withSermonsDefaults } from '@/SermonsPage/data'
import { SERMONS_DESCRIPTION } from '@/SermonsPage/defaults'
import { SERMONS_PHOTOS } from '@/SermonsPage/images'
import { getPreviewUser } from '@/utilities/drafts'
import { EMPTY } from '@/utilities/emptyStates'
import { pageMetadata } from '@/utilities/pageMetadata'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes } from '@/utilities/typography'

type Args = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Whether a search has any of the filters, as opposed to (or as well as) words in the search box
const hasFilters = (query: SermonQuery) => isFiltered({ ...query, q: undefined })

// What was typed in the search box, as the count and the page's title say it: "on John 3:16",
// "matching “grace”", "on Mark or mentioning “Mark”" (a book's name alone is a word too)
function searchPhrase({ q, reference, text }: SermonQuery): string | undefined {
  if (!q) return undefined
  if (!reference) return `matching “${q}”`
  const on = `on ${formatPassage(reference)}`
  return text ? `${on} or mentioning “${q}”` : on
}

// "12 sermons on John 3:16", "40 sermons matching “grace” (showing 1–20)", "No sermons match
// “zzqxv”."
function summary(query: SermonQuery, { docs, page, totalDocs }: SermonResults): string {
  if (!totalDocs) {
    if (!query.q) return isFiltered(query) ? 'No sermons match this search.' : EMPTY.sermons
    // The words searched for don't match on their own, or not together with the filters
    return `No sermons match “${query.q}”${hasFilters(query) ? ' with these filters' : ''}.`
  }
  let text = `${totalDocs} ${totalDocs === 1 ? 'sermon' : 'sermons'}`
  const searched = searchPhrase(query)
  if (searched) text += ` ${searched}`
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
  // The page's words and photo, from the Sermons page global: an editor previewing sees the draft
  const { isEnabled: draft } = await draftMode()
  const previewUser = await getPreviewUser(await payloadClient())
  // The newest sermon with a recording, the same one as the home page's, on the first page in the
  // default order. Searches and later pages go straight to results.
  const showLatest = !isFiltered(query) && query.page === 1 && query.sort !== 'oldest'
  const [content, facets, results, latest] = await Promise.all([
    getSermonsContent({ previewUser, photos: SERMONS_PHOTOS }),
    getSermonFacets(),
    getSermons(query),
    showLatest ? getLatestSermon() : null,
  ])

  return (
    <>
      <SermonsHero hero={content.hero} />

      {latest && (
        <Section
          aria-labelledby="latest-sermon"
          band="navy"
          className="pt-10 pb-8 md:pt-[4.25rem]"
          innerClassName="flex flex-col items-center text-center"
          spaced={false}
        >
          <h2 className="text-h2 font-heading font-semibold text-band-heading" id="latest-sermon">
            {content.latest.heading}
          </h2>
          {content.latest.intro.map((paragraph, i) => (
            <p className="mt-3 text-body" key={i}>
              {paragraph}
            </p>
          ))}
          <div className="mt-6">
            <SermonCard headingLevel="h3" look="featured" sermon={latest} />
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
              {content.archive.heading}
            </h2>
            {content.archive.intro.map((paragraph, i) => (
              <p className="mt-3" key={i}>
                {paragraph}
              </p>
            ))}
            {/* At the Watch frame's 15px, under the archive's heading */}
            <nav aria-label="Browse sermons" className="mt-3 text-[0.9375rem]">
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
              {/* A long word typed in the search box wraps rather than widening a phone's page */}
              <p className="text-sm [overflow-wrap:anywhere]" role="status">
                {summary(query, results)}
              </p>
              {results.totalDocs > 1 && <SermonSort query={query} />}
            </div>

            <LiveResults>
              {results.docs.length > 0 ? (
                <SermonList headingLevel="h3" sermons={results.docs} />
              ) : (
                results.totalDocs > 0 && (
                  <PastLastPage
                    firstPage={sermonListPath(query)}
                    lastPage={results.totalPages}
                    noun="sermons"
                  />
                )
              )}
              {!results.totalDocs && isFiltered(query) && (
                <p>
                  {/* What could find something: other words, fewer filters, or both */}
                  {query.q
                    ? hasFilters(query)
                      ? 'Try other words or fewer filters, or'
                      : 'Try other words, or'
                    : 'Try fewer filters, or'}{' '}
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
      {draft && <LivePreviewListener />}
    </>
  )
}

/**
 * What the list is, naming the search with the filters' own words: "Sermons by William Brown in
 * Isaiah 53", "Morning Worship sermons matching “grace” from 2026". A series or speaker that no
 * sermon has, which the filters don't offer, isn't named.
 */
async function listName(query: SermonQuery): Promise<string> {
  const facets = query.series || query.speaker ? await getSermonFacets() : undefined
  const series = facets?.series.find(({ slug }) => slug === query.series)
  const speaker = facets?.speakers.find(({ slug }) => slug === query.speaker)
  const service = SERVICES.find(({ value }) => value === query.service)
  const book = query.book && bookByCode(query.book)
  return [
    // As each service's own page describes its sermons
    service ? `${service.label} sermons` : 'Sermons',
    searchPhrase(query),
    series && `in the series “${curlyQuotes(series.title)}”`,
    speaker && `by ${curlyQuotes(speaker.name)}`,
    book && `in ${book.name}${query.chapter ? ` ${query.chapter}` : ''}`,
    query.year && `from ${query.year}`,
  ]
    .filter(Boolean)
    .join(' ')
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const query = parseSermonQuery(await searchParams)
  const { meta } = withSermonsDefaults(await getSermonsPage())
  return pageMetadata({
    // Each search, order and page of the list has its own title, so a browser's tabs and history
    // and a screen reader tell them apart
    title: listTitle(await listName(query), query),
    description: meta?.description?.trim() || SERMONS_DESCRIPTION,
    image: meta?.image,
    // The page's own address, written the one way the site links to it
    path: sermonListPath(query, query.page),
    // Searches and filtered lists are endless variations of this page, and oldest first lists the
    // same sermons
    noindex: isFiltered(query) || query.sort === 'oldest',
  })
}
