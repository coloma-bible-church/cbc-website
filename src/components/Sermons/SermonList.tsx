import React from 'react'

import type { SermonListItem } from '@/sermons/queries'
import { cn } from '@/utilities/ui'
import { SermonCard } from './SermonCard'

export { dotted } from './SermonCard'

/** A page of sermons: a play button and the details of each, two across on a wide screen */
export const SermonList: React.FC<{
  className?: string
  /** The heading level of each sermon's title, one below the page's own heading */
  headingLevel?: 'h2' | 'h3'
  /** Leaves out what the whole page is already about */
  hide?: 'speaker' | 'series' | 'service'
  sermons: SermonListItem[]
}> = ({ className, headingLevel = 'h2', hide, sermons }) => (
  <ul className={cn('grid gap-x-6 gap-y-8 md:grid-cols-2 md:gap-y-10', className)}>
    {sermons.map((sermon) => (
      <li key={sermon.id}>
        <SermonCard headingLevel={headingLevel} hide={hide} sermon={sermon} />
      </li>
    ))}
  </ul>
)
