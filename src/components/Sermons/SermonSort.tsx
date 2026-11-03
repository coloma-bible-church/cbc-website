import Link from 'next/link'
import React from 'react'

import { sermonListPath, type SermonQuery } from '@/sermons/queries'

const ORDERS: { sort: SermonQuery['sort']; label: string }[] = [
  { sort: undefined, label: 'Newest first' },
  { sort: 'oldest', label: 'Oldest first' },
]

/**
 * Newest or oldest first, the current order marked. Plain links, so they work without JavaScript:
 * each keeps the rest of the search and goes back to the first page.
 */
export const SermonSort: React.FC<{
  /** The list's own address, if not /sermons */
  path?: string
  query: SermonQuery
}> = ({ path, query }) => (
  <nav aria-label="Sort sermons" className="flex gap-3 text-sm text-muted-foreground">
    {ORDERS.map(({ sort, label }) => {
      const current = query.sort === sort
      return (
        <Link
          aria-current={current ? 'true' : undefined}
          className={current ? 'font-semibold text-foreground' : 'underline hover:text-foreground'}
          href={sermonListPath({ ...query, sort }, 1, path)}
          key={label}
        >
          {label}
        </Link>
      )
    })}
  </nav>
)
