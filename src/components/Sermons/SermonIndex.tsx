import Link from '@/components/Link'
import React from 'react'

import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import type { SearchParams } from '@/sermons/queries'
import { curlyQuotes } from '@/utilities/typography'
import { formatSermonDate } from './format'
import { dotted } from './SermonList'

export type SermonIndexEntry = {
  href: string
  name: string
  /** How many published sermons it has */
  count: number
  /** When the latest of them was preached */
  latest?: string
}

/** The order of a list: the one with the most recent sermon first, or A–Z by name */
export type IndexOrder = 'recent' | 'name'

/** The order a list's address asks for: ?sort=name for A–Z, and otherwise the most recent first */
export const indexOrder = (params: SearchParams): IndexOrder =>
  [params.sort].flat()[0] === 'name' ? 'name' : 'recent'

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })

export function sortEntries<T extends Pick<SermonIndexEntry, 'name' | 'latest'>>(
  entries: T[],
  order: IndexOrder,
): T[] {
  // Payload gives every date as an ISO string in UTC, so they sort as text
  const byRecent = (a: T, b: T) => (b.latest ?? '').localeCompare(a.latest ?? '') || byName(a, b)
  return [...entries].sort(order === 'name' ? byName : byRecent)
}

/**
 * Series, speakers or services, two across on a desktop: each one's name, how many sermons it has
 * and when the latest was preached. The site search lists the ones it finds the same way.
 */
export const SermonIndexList: React.FC<{
  entries: SermonIndexEntry[]
  /** The heading level of each name, one below the page's own heading */
  headingLevel?: 'h2' | 'h3'
}> = ({ entries, headingLevel: Heading = 'h2' }) => (
  <ul className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
    {entries.map(({ count, href, latest, name }) => (
      <li key={href}>
        <Heading className="font-sans text-xl font-semibold leading-snug text-pretty">
          <Link className="hover:underline" href={href}>
            {curlyQuotes(name)}
          </Link>
        </Heading>
        <p className="mt-1 text-sm text-navy/75">
          {dotted([
            `${count} ${count === 1 ? 'sermon' : 'sermons'}`,
            latest && (
              <>
                most recent <time dateTime={latest}>{formatSermonDate(latest)}</time>
              </>
            ),
          ])}
        </p>
      </li>
    ))}
  </ul>
)

const ORDERS: { order: IndexOrder; label: string; search: string }[] = [
  { order: 'recent', label: 'Most recent', search: '' },
  { order: 'name', label: 'A–Z', search: '?sort=name' },
]

/** A page listing the series, speakers or services that have sermons */
export const SermonIndex: React.FC<{
  /** What the page says when there's nothing to list */
  empty: string
  entries: SermonIndexEntry[]
  /** Offers the orders when given: the list's order and its address */
  sort?: { order: IndexOrder; path: string }
  title: string
}> = ({ empty, entries, sort, title }) => (
  <>
    <Hero
      compact
      innerClassName="mx-auto w-full max-w-[58rem]"
      eyebrow={
        <nav aria-label="Breadcrumb">
          <Link className="hover:underline" href="/sermons">
            Sermons
          </Link>
        </nav>
      }
      heading={title}
    />

    <Section band="off-white" className="pt-12 pb-14" spaced={false}>
      <div className="mx-auto max-w-[58rem]">
        {sort && entries.length > 1 && (
          <nav aria-label="Sort" className="mb-8 flex gap-3 text-sm">
            <span>Sort by</span>
            {ORDERS.map(({ order, label, search }) =>
              order === sort.order ? (
                <span aria-current="true" className="font-semibold" key={order}>
                  {label}
                </span>
              ) : (
                <Link
                  className="underline hover:no-underline"
                  href={`${sort.path}${search}`}
                  key={order}
                >
                  {label}
                </Link>
              ),
            )}
          </nav>
        )}

        {entries.length > 0 ? <SermonIndexList entries={entries} /> : <p>{empty}</p>}
      </div>
    </Section>
  </>
)
