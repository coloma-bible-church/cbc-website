import type { Metadata } from 'next/types'

import configPromise from '@payload-config'
import Link from '@/components/Link'
import { getPayload } from 'payload'
import React from 'react'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { sermonMetadata } from '@/components/Sermons/format'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { SermonMatches } from '@/components/SiteSearch/SermonMatches'
import { parseSermonQuery } from '@/sermons/queries'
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
    <>
      <Hero compact heading="Search" innerClassName="mx-auto w-full max-w-[58rem]">
        <p>Find sermons by topic, speaker, series or Bible passage.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[58rem]">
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
              <Link className="underline" href="/sermons">
                see all sermons
              </Link>
              .
            </p>
          )}
        </div>
      </Section>
    </>
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  return sermonMetadata({
    title: 'Search',
    description:
      'Search the sermons preached at Coloma Bible Church by topic, speaker, series or Bible passage.',
    path: '/search',
    // Each search is an endless variation of this page, as on the sermon list
    noindex: Boolean(searchedFor((await searchParams).q)),
  })
}
