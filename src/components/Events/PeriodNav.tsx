import React from 'react'

import { Pager, type PagerLink } from '@/components/Pager'

/**
 * Links to the month or year before and after, either left out where the calendar stops: the
 * site's pager, as the sermon and bulletin lists have, with no "Page X of Y"
 */
export const PeriodNav: React.FC<{
  className?: string
  /** What the links step through: "Months", "Years" */
  label: string
  next?: PagerLink
  previous?: PagerLink
}> = (props) => <Pager {...props} />
