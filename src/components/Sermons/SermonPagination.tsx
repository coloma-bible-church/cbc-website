import React from 'react'

import { numberedPages, Pager } from '@/components/Pager'
import { sermonListPath, type SermonQuery } from '@/sermons/queries'

/** Previous and next links that keep the search, on the list's own address (/sermons if none) */
export const SermonPagination: React.FC<{
  page: number
  path?: string
  query: SermonQuery
  totalPages: number
}> = ({ page, path, query, totalPages }) => (
  <Pager
    className="mt-12"
    label="Pages of sermons"
    {...numberedPages(page, totalPages, (other) => sermonListPath(query, other, path))}
  />
)
