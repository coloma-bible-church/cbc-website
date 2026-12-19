import type { Metadata } from 'next'

import Link from '@/components/Link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { Hero } from '@/components/Hero'
import { Media } from '@/components/Media'
import { Section } from '@/components/Section'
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
import { pageMetadata } from '@/utilities/pageMetadata'
import { curlyQuotes } from '@/utilities/typography'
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
 * A group page's title, in the one pattern of "Speaker: William Brown" (", page 2" past the first
 * page, as on Bulletins), and its own address, written the one way the site links to it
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
  return pageMetadata({
    title: `${label}: ${curlyQuotes(name)}${query.page > 1 ? `, page ${query.page}` : ''}`,
    description,
    path: sermonListPath(query, query.page, path),
    // Oldest first lists the same sermons as the page itself. Until there are some, there's
    // nothing on the page to find.
    noindex: query.sort === 'oldest' || !matchesFacets({ page: 1, ...filter }, facets),
  })
}

const IMAGES = {
  // A series' image, beside the name on wide screens and under it on narrow ones
  wide: { box: 'aspect-video w-full md:w-80', size: '(min-width: 768px) 20rem, 100vw' },
  // A speaker's photo
  round: { box: 'size-32 rounded-full', size: '8rem' },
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
    <article>
      <Hero
        aside={
          resource &&
          shape && (
            <div className={`relative shrink-0 overflow-hidden ${shape.box}`}>
              <Media fill imgClassName="object-cover" resource={resource} size={shape.size} />
            </div>
          )
        }
        compact
        innerClassName="mx-auto w-full max-w-[58rem]"
        eyebrow={
          <>
            <nav aria-label="Breadcrumb" className="mb-2">
              <Link className="hover:underline" href="/sermons">
                Sermons
              </Link>
              <span aria-hidden="true"> / </span>
              <Link className="hover:underline" href={breadcrumb.href}>
                {breadcrumb.label}
              </Link>
            </nav>
            <p className="uppercase">{label}</p>
          </>
        }
        heading={curlyQuotes(name)}
      >
        {subtitle && <p className="text-body">{subtitle}</p>}
        {description && <p className="text-body-sm whitespace-pre-line">{description}</p>}
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[58rem]">
          <div className="mb-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2 className="text-h3 font-heading font-semibold">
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
      </Section>
    </article>
  )
}
