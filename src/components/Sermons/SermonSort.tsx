import Link from '@/components/Link'
import React from 'react'

import { sermonListPath, type SermonQuery } from '@/sermons/queries'

const ORDERS: { sort: SermonQuery['sort']; label: string }[] = [
  { sort: undefined, label: 'Newest first' },
  { sort: 'oldest', label: 'Oldest first' },
]

/**
 * A sermon list's title with its order, as these links name it, and its page, for its browser tab
 * and search results: "Sermons by William Brown, oldest first, page 2". Newest first, the usual
 * order, goes unsaid.
 */
export const listTitle = (title: string, { page, sort }: Pick<SermonQuery, 'page' | 'sort'>) =>
  [
    title,
    sort && ORDERS.find((order) => order.sort === sort)?.label.toLowerCase(),
    page > 1 && `page ${page}`,
  ]
    .filter(Boolean)
    .join(', ')

/**
 * Newest or oldest first, the current order marked. Plain links, so they work without JavaScript:
 * each keeps the rest of the search and goes back to the first page.
 */
export const SermonSort: React.FC<{
  /** The list's own address, if not /sermons */
  path?: string
  query: SermonQuery
}> = ({ path, query }) => (
  <nav aria-label="Sort sermons" className="flex gap-3 text-sm text-navy">
    {ORDERS.map(({ sort, label }) => {
      const current = query.sort === sort
      return (
        <Link
          aria-current={current ? 'true' : undefined}
          className={current ? 'font-semibold' : 'underline hover:no-underline'}
          href={sermonListPath({ ...query, sort }, 1, path)}
          key={label}
          scroll={false}
        >
          {label}
        </Link>
      )
    })}
  </nav>
)
