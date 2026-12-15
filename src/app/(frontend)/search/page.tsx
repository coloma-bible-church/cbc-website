import type { Metadata } from 'next/types'

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import React from 'react'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { SermonMatches } from '@/components/SiteSearch/SermonMatches'
import { searchSermons } from './searchSermons'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { pageTitle } from '@/utilities/siteName'

type Args = {
  searchParams: Promise<{
    q?: string | string[]
  }>
}

// Each word becomes its own pattern match, so keep searches short
const MAX_QUERY_LENGTH = 100
const MAX_WORDS = 8

export default async function Page({ searchParams: searchParamsPromise }: Args) {
  const { q } = await searchParamsPromise
  const query = (Array.isArray(q) ? q[0] : q)
    ?.replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
    .split(' ')
    .slice(0, MAX_WORDS)
    .join(' ')
    .trim()
  // Only when there's something to look for: without a search, the page is just the box
  const sermonSearch = query
    ? await searchSermons(await getPayload({ config: configPromise }), query)
    : null

  return (
    <div className="pt-24 pb-24">
      <div className="container mb-16">
        <div className="prose dark:prose-invert max-w-none text-center">
          <h1 className="mb-8 lg:mb-16">Search</h1>

          <div className="max-w-[50rem] mx-auto">
            <SiteSearchForm q={query} />
          </div>
        </div>
      </div>

      {sermonSearch && (
        <div className="container">
          <SermonMatches {...sermonSearch} />
        </div>
      )}

      {query && !sermonSearch && <div className="container">No results found.</div>}
    </div>
  )
}

export function generateMetadata(): Metadata {
  // The same title when the page is shared, not the site's name alone
  return {
    title: pageTitle('Search'),
    openGraph: mergeOpenGraph({ title: pageTitle('Search'), url: '/search' }),
  }
}
