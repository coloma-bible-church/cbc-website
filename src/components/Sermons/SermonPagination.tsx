import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { Button } from '@/components/ui/button'
import { sermonListPath, type SermonQuery } from '@/sermons/queries'

/** Previous and next links that keep the search */
export const SermonPagination: React.FC<{
  page: number
  query: SermonQuery
  totalPages: number
}> = ({ page, query, totalPages }) => {
  // From a page past the end, "previous" goes back to the last one
  const previous = Math.min(page - 1, totalPages)
  if (previous < 1 && page >= totalPages) return null

  return (
    <nav aria-label="Pages of sermons" className="mt-8 flex items-center justify-between gap-4">
      {previous >= 1 ? (
        <Button asChild variant="outline">
          <Link href={sermonListPath(query, previous)} rel="prev">
            <ChevronLeft aria-hidden="true" />
            Previous
          </Link>
        </Button>
      ) : (
        <span />
      )}
      {page <= totalPages && (
        <p className="text-sm text-muted-foreground">
          Page {page} of {totalPages}
        </p>
      )}
      {page < totalPages ? (
        <Button asChild variant="outline">
          <Link href={sermonListPath(query, page + 1)} rel="next">
            Next
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  )
}
