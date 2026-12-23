import { CalendarClock, CalendarX2, MapPin } from 'lucide-react'
import React from 'react'

import type { ServiceChange } from '@/events/arrange'
import { formatDay, formatShortDay, formatTimeOfDay } from '@/google/events'
import { cn } from '@/utilities/ui'
import { PlaceLink } from './PlaceLink'

// "December 23", or "Thursday, December 24" with its weekday. A no-break space keeps the month with
// its day: a narrow screen never leaves "December" at the end of a line and "23" on the next
const Day: React.FC<{ day: string; now?: Date; weekday?: boolean }> = ({ day, now, weekday }) => (
  <time dateTime={day}>
    {(weekday ? formatDay : formatShortDay)(day, now).replace(/ (\d)/, '\u00a0$1')}
  </time>
)

// " moved to Thursday, December 31, 6:30 pm", or " moved to 10:00 am" when it's still that day
const MovedTo: React.FC<{ change: ServiceChange; now?: Date }> = ({ change, now }) => {
  const { day, movedTo } = change
  if (!movedTo) return null
  const time = movedTo.time && formatTimeOfDay(movedTo.time)
  return movedTo.day === day ? (
    <> moved to {time ?? 'all day'}</>
  ) : (
    <>
      {' '}
      moved to <Day day={movedTo.day} now={now} weekday />
      {time && `, ${time}`}
    </>
  )
}

// " at Hagar Park" or " online", the place linked
const Place: React.FC<{ change: ServiceChange }> = ({ change: { place } }) => {
  if (!place) return null
  const { name, href, web = false } = place
  return (
    <>
      {web ? ' ' : ' at '}
      {/* Padded to at least 24 pixels high to tap, still wrapping as the words around it do */}
      <PlaceLink
        className="py-1 underline underline-offset-2 hover:no-underline"
        href={href}
        web={web}
      >
        {name}
      </PlaceLink>
    </>
  )
}

/**
 * What's different about a date of a weekly service, with its icon: "Not meeting December 23",
 * "December 27 moved to 10:00 am", "July 4 at Hagar Park". Under the Events pages' weekly services,
 * and under a service on the home, About and Contact pages: all of them say its day of the week just
 * before, so the note names one only for a date it moved to. Colored by where it's shown.
 */
export const ServiceChangeNote: React.FC<{
  change: ServiceChange
  className?: string
  /** A date in another year than this one is written with it */
  now?: Date
  /** The services it's about, where the line above lists more than these */
  titles?: string[]
}> = ({ change, className, now, titles = [] }) => {
  const { canceled, day, movedTo } = change
  const Icon = canceled ? CalendarX2 : movedTo ? CalendarClock : MapPin
  const about = titles.join(', ')
  return (
    <p className={cn('flex items-start gap-2 font-semibold', className)}>
      <Icon aria-hidden="true" className="mt-[0.3em] size-4 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {canceled ? (
          <>
            Not meeting <Day day={day} now={now} />
            {about && `: ${about}`}
          </>
        ) : (
          <>
            {about && `${about}: `}
            <Day day={day} now={now} />
            <MovedTo change={change} now={now} />
            <Place change={change} />
          </>
        )}
      </span>
    </p>
  )
}
