import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/utilities/ui'
import { sermonListPath, type SermonQuery } from '@/sermons/queries'

// White on the off-white band, as designed: a hairline keeps its edge. 104px wide, 30px tall.
const buttonClass = 'min-h-11 w-[6.5rem] border border-navy/15 px-3 lg:min-h-[1.875rem]'

/** Previous and next links that keep the search, on the list's own address (/sermons if none) */
export const SermonPagination: React.FC<{
  page: number
  path?: string
  query: SermonQuery
  totalPages: number
}> = ({ page, path, query, totalPages }) => {
  // From a page past the end, "previous" goes back to the last one
  const previous = Math.min(page - 1, totalPages)
  if (previous < 1 && page >= totalPages) return null

  return (
    <nav
      aria-label="Pages of sermons"
      className="mt-12 grid grid-cols-[1fr_auto_1fr] items-center gap-4"
    >
      {previous >= 1 ? (
        <Button asChild className={buttonClass} variant="light">
          <Link href={sermonListPath(query, previous, path)} rel="prev">
            <ChevronLeft aria-hidden="true" />
            Previous
          </Link>
        </Button>
      ) : (
        <span aria-hidden="true" />
      )}
      {page <= totalPages && (
        <p className="col-start-2 text-base">
          Page {page} of {totalPages}
        </p>
      )}
      {page < totalPages ? (
        <Button asChild className={cn(buttonClass, 'col-start-3 justify-self-end')} variant="light">
          <Link href={sermonListPath(query, page + 1, path)} rel="next">
            Next
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  )
}
