import Link from 'next/link'
import React from 'react'

import type { SearchParams } from '@/sermons/queries'
import { formatSermonDate } from './format'
import { HeaderTheme } from './HeaderTheme'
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
  <div className="pt-24 pb-24">
    <HeaderTheme />
    <div className="container">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
        <Link className="hover:underline" href="/sermons">
          Sermons
        </Link>
      </nav>

      <h1 className="mb-8 text-3xl font-semibold md:text-5xl">{title}</h1>

      {sort && entries.length > 1 && (
        <nav aria-label="Sort" className="mb-4 flex gap-3 text-sm text-muted-foreground">
          <span>Sort by</span>
          {ORDERS.map(({ order, label, search }) =>
            order === sort.order ? (
              <span aria-current="true" className="font-semibold text-foreground" key={order}>
                {label}
              </span>
            ) : (
              <Link
                className="underline hover:text-foreground"
                href={`${sort.path}${search}`}
                key={order}
              >
                {label}
              </Link>
            ),
          )}
        </nav>
      )}

      {entries.length > 0 ? (
        <ul className="divide-y divide-border border-y border-border">
          {entries.map(({ count, href, latest, name }) => (
            <li className="py-4" key={href}>
              <h2 className="text-lg font-semibold leading-snug">
                <Link className="hover:underline" href={href}>
                  {name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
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
      ) : (
        <p>{empty}</p>
      )}
    </div>
  </div>
)
