import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/utilities/ui'

/** One of the pager's two links: where it goes and what it says ("Previous", "December 2026") */
export type PagerLink = { href: string; label: string }

/**
 * The pager's buttons, the same on every list: white on the off-white band, as designed, with a
 * hairline for an edge that darkens on hover (the light button's own hover is the band's color).
 * 104px wide, or wider for a longer label ("December 2026"), with 12px inside each end (has-[>svg]:,
 * as the button's own padding for one with an icon is wider); 30px tall on a wide screen and 44px
 * on a phone.
 */
export const PAGER_BUTTON_CLASS =
  'min-h-11 min-w-[6.5rem] border border-navy/15 has-[>svg]:px-3 hover:border-navy/40 lg:min-h-[1.875rem]'

/**
 * Links to the page before and after, either left out at an end, and between them where the
 * visitor is ("Page 2 of 48"), if given. With that, the three sit in a grid so the words stay in
 * the middle whichever link is missing; without it, the links wrap onto two lines on a narrow
 * screen if they need to. With neither link, nothing.
 */
export const Pager: React.FC<{
  className?: string
  /** What the links step through, for screen readers: "Pages of sermons", "Months" */
  label: string
  next?: PagerLink
  previous?: PagerLink
  /** Where the visitor is, between the links: "Page 2 of 48" */
  status?: string
}> = ({ className, label, next, previous, status }) => {
  if (!previous && !next) return null
  return (
    <nav
      aria-label={label}
      className={cn(
        status
          ? 'grid grid-cols-[1fr_auto_1fr] items-center gap-4'
          : 'flex flex-wrap justify-between gap-4',
        className,
      )}
    >
      {previous ? (
        <Button asChild className={cn(PAGER_BUTTON_CLASS, 'justify-self-start')} variant="light">
          <Link href={previous.href} rel="prev">
            <ChevronLeft aria-hidden="true" />
            {previous.label}
          </Link>
        </Button>
      ) : (
        <span aria-hidden="true" />
      )}
      {status && <p className="col-start-2 text-base">{status}</p>}
      {next ? (
        <Button
          asChild
          className={cn(PAGER_BUTTON_CLASS, 'col-start-3 ml-auto justify-self-end')}
          variant="light"
        >
          <Link href={next.href} rel="next">
            {next.label}
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  )
}

/**
 * The Pager's links and "Page X of Y" for page `page` of a numbered list, with `href` giving each
 * page's address. From a page past the end, the link before goes back to the last page, and
 * there's no "Page X of Y".
 */
export function numberedPages(
  page: number,
  totalPages: number,
  href: (page: number) => string,
  labels: { previous: string; next: string } = { previous: 'Previous', next: 'Next' },
): Pick<React.ComponentProps<typeof Pager>, 'next' | 'previous' | 'status'> {
  const previous = Math.min(page - 1, totalPages)
  return {
    previous: previous >= 1 ? { href: href(previous), label: labels.previous } : undefined,
    next: page < totalPages ? { href: href(page + 1), label: labels.next } : undefined,
    status: page <= totalPages ? `Page ${page} of ${totalPages}` : undefined,
  }
}
