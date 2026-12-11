import type { Metadata } from 'next/types'

import { CollectionArchive } from '@/components/CollectionArchive'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import React from 'react'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { SermonMatches } from '@/components/SiteSearch/SermonMatches'
import PageClient from './page.client'
import { CardPostData } from '@/components/Card'
import { searchSermons } from './searchSermons'
import { pageTitle } from '@/utilities/siteName'

type Args = {
  searchParams: Promise<{
    q?: string | string[]
  }>
}

// Each word becomes its own pattern match on four fields, so keep searches short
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
  const payload = await getPayload({ config: configPromise })

  // The search index holds only posts. Sermons, speakers and series are searched where they are,
  // and only when there's something to look for.
  const [posts, sermonSearch] = await Promise.all([
    payload.find({
      collection: 'search',
      depth: 1,
      limit: 12,
      select: {
        title: true,
        slug: true,
        categories: true,
        meta: true,
      },
      // pagination: false reduces overhead if you don't need totalDocs
      pagination: false,
      ...(query
        ? {
            where: {
              or: [
                {
                  title: {
                    like: query,
                  },
                },
                {
                  'meta.description': {
                    like: query,
                  },
                },
                {
                  'meta.title': {
                    like: query,
                  },
                },
                {
                  slug: {
                    like: query,
                  },
                },
              ],
            },
          }
        : {}),
    }),
    query ? searchSermons(payload, query) : null,
  ])

  const postList = posts.docs.length > 0 && (
    <CollectionArchive posts={posts.docs as CardPostData[]} />
  )

  return (
    <div className="pt-24 pb-24">
      <PageClient />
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

      {/* A search sorts what it finds into sections; without one, the latest posts are listed */}
      {postList &&
        (query ? (
          <section aria-labelledby="search-posts">
            <div className="container">
              <h2 className="mb-4 text-2xl font-semibold" id="search-posts">
                Posts
              </h2>
            </div>
            {postList}
          </section>
        ) : (
          postList
        ))}

      {!postList && !sermonSearch && <div className="container">No results found.</div>}
    </div>
  )
}

export function generateMetadata(): Metadata {
  return {
    title: pageTitle('Search'),
  }
}
