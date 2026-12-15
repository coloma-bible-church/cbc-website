import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/utilities/ui'

type PeriodLink = { href: string; label: string }

// White on the off-white band with a hairline, as the sermon list's Previous and Next
const buttonClass = 'min-h-11 border border-navy/15 px-3 lg:min-h-[1.875rem]'

/** Links to the month or year before and after, either left out where the calendar stops */
export const PeriodNav: React.FC<{
  className?: string
  /** What the links step through: "Months", "Years" */
  label: string
  next?: PeriodLink
  previous?: PeriodLink
}> = ({ className, label, next, previous }) => (
  <nav aria-label={label} className={cn('flex flex-wrap justify-between gap-4', className)}>
    {previous ? (
      <Button asChild className={buttonClass} variant="light">
        <Link href={previous.href} rel="prev">
          <ChevronLeft aria-hidden="true" />
          {previous.label}
        </Link>
      </Button>
    ) : (
      <span aria-hidden="true" />
    )}
    {next ? (
      <Button asChild className={cn(buttonClass, 'ml-auto')} variant="light">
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
