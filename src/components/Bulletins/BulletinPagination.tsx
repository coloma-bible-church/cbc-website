import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { bulletinsPath } from '@/bulletins/paths'
import { Button } from '@/components/ui/button'

/** Previous and next links for the list of bulletins */
export const BulletinPagination: React.FC<{ page: number; totalPages: number }> = ({
  page,
  totalPages,
}) => {
  // From a page past the end, "previous" goes back to the last one
  const previous = Math.min(page - 1, totalPages)
  if (previous < 1 && page >= totalPages) return null

  return (
    <nav aria-label="Pages of bulletins" className="mt-8 flex items-center justify-between gap-4">
      {previous >= 1 ? (
        <Button asChild variant="outline">
          <Link href={bulletinsPath(previous)} rel="prev">
            <ChevronLeft aria-hidden="true" />
            Newer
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
          <Link href={bulletinsPath(page + 1)} rel="next">
            Older
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  )
}
