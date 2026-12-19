import type { Metadata } from 'next/types'

import configPromise from '@payload-config'
import Link from '@/components/Link'
import { getPayload } from 'payload'
import React from 'react'
import { InnerPage } from '@/components/InnerPage'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { SermonMatches } from '@/components/SiteSearch/SermonMatches'
import { parseSermonQuery } from '@/sermons/queries'
import { SERMONS_PATH } from '@/sermons/urls'
import { pageMetadata } from '@/utilities/pageMetadata'
import { searchSermons } from './searchSermons'

type Args = {
  searchParams: Promise<{
    q?: string | string[]
  }>
}

// The search box as the sermon search reads it: the first q, trimmed and shortened
const searchedFor = (q: string | string[] | undefined) => parseSermonQuery({ q }).q

export default async function Page({ searchParams: searchParamsPromise }: Args) {
  const query = searchedFor((await searchParamsPromise).q)
  // Only when there's something to look for: without a search, the page is just the box
  const sermonSearch = query
    ? await searchSermons(await getPayload({ config: configPromise }), query)
    : null

  return (
    <InnerPage
      intro={<p>Find sermons by topic, speaker, series or Bible passage.</p>}
      title="Search"
      width="wide"
    >
      <SiteSearchForm q={query} />

      {sermonSearch && (
        <div className="mt-12">
          <SermonMatches {...sermonSearch} />
        </div>
      )}

      {query && !sermonSearch && (
        // A long word or a pasted address wraps rather than widening the page on a phone
        <p className="mt-8 [overflow-wrap:anywhere]">
          No sermons, speakers or series match “{query}”. Try other words, or{' '}
          <Link className="underline" href={SERMONS_PATH}>
            see all sermons
          </Link>
          .
        </p>
      )}
    </InnerPage>
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const query = searchedFor((await searchParams).q)
  return pageMetadata({
    // A search has its own title, so a browser's tabs and history tell searches apart
    title: query ? `Search results for “${query}”` : 'Search',
    description:
      'Search the sermons preached at Coloma Bible Church by topic, speaker, series or Bible passage.',
    path: '/search',
    // Each search is an endless variation of this page, as on the sermon list
    noindex: Boolean(query),
  })
}
