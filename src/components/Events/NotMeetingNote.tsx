import { CalendarX2 } from 'lucide-react'
import React from 'react'

import { formatDay } from '@/google/events'
import { cn } from '@/utilities/ui'

// "Wednesday, December 23", with a no-break space keeping the month with its day: a narrow screen
// may wrap after the weekday, but never leaves "December" at the end of a line and "23" on the next
const dayUnbroken = (day: string, now?: Date) => formatDay(day, now).replace(/ (\d)/, '\u00a0$1')

/**
 * "Not meeting Wednesday, December 23", with its icon: under the Events pages' weekly services,
 * and under a service's time on the home, About and Contact pages. Colored by where it's shown.
 */
export const NotMeetingNote: React.FC<{
  className?: string
  /** The canceled date, YYYY-MM-DD */
  day: string
  /** A date in another year than this one is written with it */
  now?: Date
  /** The services it's about, where the line above lists more than these */
  titles?: string[]
}> = ({ className, day, now, titles = [] }) => (
  <p className={cn('flex items-start gap-2 font-semibold', className)}>
    <CalendarX2 aria-hidden="true" className="mt-[0.3em] size-4 shrink-0" />
    <span>
      Not meeting <time dateTime={day}>{dayUnbroken(day, now)}</time>
      {titles.length > 0 && `: ${titles.join(', ')}`}
    </span>
  </p>
)
