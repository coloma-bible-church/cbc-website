import type { Metadata } from 'next'

import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { Media } from '@/components/Media'
import type { Media as MediaType } from '@/payload-types'
import {
  getSermonFacets,
  getSermons,
  matchesFacets,
  parseGroupQuery,
  sermonListPath,
  withoutEmptyParams,
  type SearchParams,
  type SermonQuery,
} from '@/sermons/queries'
import { cn } from '@/utilities/ui'
import { sermonMetadata } from './format'
import { HeaderTheme } from './HeaderTheme'
import { SermonList } from './SermonList'
import { SermonPagination } from './SermonPagination'
import { SermonSort } from './SermonSort'

/** The one series, speaker or service whose sermons a page lists */
export type SermonGroupFilter = Pick<SermonQuery, 'series' | 'speaker' | 'service'>

/**
 * The page and order a group's page is asked for. Like /sermons, an address with empty parameters
 * or page=1 redirects to the one without them.
 */
export async function sermonGroupQuery(searchParams: Promise<SearchParams>, path: string) {
  const params = await searchParams
  const clean = withoutEmptyParams(params, path)
  if (clean) permanentRedirect(clean)
  return parseGroupQuery(params)
}

/**
 * A group page's title, in the one pattern of "Speaker: William Brown", and its own address,
 * written the one way the site links to it
 */
export async function sermonGroupMetadata({
  description,
  filter,
  label,
  name,
  path,
  searchParams,
}: {
  description: string
  filter: SermonGroupFilter
  label: string
  name: string
  path: string
  searchParams: Promise<SearchParams>
}): Promise<Metadata> {
  const query = parseGroupQuery(await searchParams)
  const facets = await getSermonFacets()
  return sermonMetadata({
    title: `${label}: ${name}`,
    description,
    path: sermonListPath(query, query.page, path),
    // Oldest first lists the same sermons as the page itself. Until there are some, there's
    // nothing on the page to find.
    noindex: query.sort === 'oldest' || !matchesFacets({ page: 1, ...filter }, facets),
  })
}

const IMAGES = {
  // A series' image: across a phone, beside the name on wider screens
  wide: {
    box: 'aspect-video w-full rounded-lg md:w-80',
    header: 'md:flex-row md:items-start',
    size: '(min-width: 768px) 20rem, 100vw',
  },
  // A speaker's photo
  round: { box: 'size-32 rounded-full', header: 'sm:flex-row sm:items-start', size: '8rem' },
}

/** A series', speaker's or service's page: what it is, then all its sermons, a page at a time */
export const SermonGroup: React.FC<{
  /** The list of all series, speakers or services */
  breadcrumb: { href: string; label: string }
  /** A series' description or a speaker's bio */
  description?: string | null
  filter: SermonGroupFilter
  /** Leaves out of each sermon what the whole page is about */
  hide: 'series' | 'speaker' | 'service'
  /** A series' image or a speaker's photo, if it has one */
  image?: { resource?: MediaType | number | null; shape: keyof typeof IMAGES }
  /** What it is, above its name: "Sermon series" */
  label: string
  name: string
  /** The page's own address */
  path: string
  query: Pick<SermonQuery, 'page' | 'sort'>
  /** Under the name, such as a speaker's role */
  subtitle?: string | null
}> = async ({
  breadcrumb,
  description,
  filter,
  hide,
  image,
  label,
  name,
  path,
  query,
  subtitle,
}) => {
  // The same cached lists as /sermons?series=…, ?speaker=… and ?service=…
  const { docs, page, totalDocs, totalPages } = await getSermons({ ...query, ...filter })
  const resource = typeof image?.resource === 'object' ? image.resource : null
  const shape = image && IMAGES[image.shape]

  return (
    <article className="pt-24 pb-24">
      <HeaderTheme />

      <div className="container">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
          <Link className="hover:underline" href="/sermons">
            Sermons
          </Link>
          <span aria-hidden="true"> / </span>
          <Link className="hover:underline" href={breadcrumb.href}>
            {breadcrumb.label}
          </Link>
        </nav>

        <header className={cn('mb-12 flex flex-col gap-6', resource && shape?.header)}>
          {resource && shape && (
            <div className={cn('relative shrink-0 overflow-hidden', shape.box)}>
              <Media fill imgClassName="object-cover" resource={resource} size={shape.size} />
            </div>
          )}
          <div>
            <p className="text-sm uppercase text-muted-foreground">{label}</p>
            <h1 className="mt-1 text-3xl font-semibold md:text-5xl">{name}</h1>
            {subtitle && <p className="mt-2 text-lg text-muted-foreground">{subtitle}</p>}
            {description && <p className="mt-4 max-w-[48rem] whitespace-pre-line">{description}</p>}
          </div>
        </header>

        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 className="text-2xl font-semibold">
            {totalDocs
              ? `${totalDocs} ${totalDocs === 1 ? 'sermon' : 'sermons'}`
              : 'No sermons yet'}
          </h2>
          {totalDocs > 1 && <SermonSort path={path} query={query} />}
        </div>

        {docs.length > 0 ? (
          <SermonList headingLevel="h3" hide={hide} sermons={docs} />
        ) : (
          totalDocs > 0 && (
            <p>
              There are no more sermons after page {totalPages}.{' '}
              <Link className="underline" href={sermonListPath(query, 1, path)}>
                Back to the first page
              </Link>
            </p>
          )
        )}

        <SermonPagination page={page} path={path} query={query} totalPages={totalPages} />
      </div>
    </article>
  )
}
