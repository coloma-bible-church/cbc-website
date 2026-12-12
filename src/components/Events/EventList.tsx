import React from 'react'

import { groupEventsByMonth } from '@/events/group'
import { linkifyText } from '@/events/linkify'
import {
  type CalendarEvent,
  eventStartDay,
  formatEventDate,
  formatEventTime,
} from '@/google/events'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { cn } from '@/utilities/ui'

const Description: React.FC<{ text: string }> = ({ text }) => (
  <p className="mt-2 whitespace-pre-line break-words text-sm">
    {linkifyText(text).map((part, index) =>
      part.href ? (
        <a
          className="underline underline-offset-2 hover:no-underline"
          href={part.href}
          key={index}
          rel="noopener noreferrer"
        >
          {part.text}
        </a>
      ) : (
        <React.Fragment key={index}>{part.text}</React.Fragment>
      ),
    )}
  </p>
)

export const EventItem: React.FC<{
  event: CalendarEvent
  headingLevel?: 'h3' | 'h4'
  now?: Date
}> = ({ event, headingLevel: Heading = 'h3', now }) => (
  <li className="py-5">
    <p className="text-sm font-medium text-accent-hover">
      <time dateTime={eventStartDay(event)}>{formatEventDate(event, now)}</time>
    </p>
    <Heading className="mt-1 text-lg font-semibold leading-snug">{event.title}</Heading>
    <p className="mt-1 text-sm text-muted-foreground">{formatEventTime(event) ?? 'All day'}</p>
    {event.location && <p className="mt-1 text-sm">{event.location}</p>}
    {event.description && <Description text={event.description} />}
  </li>
)

/** Events grouped under a heading for each month */
export const EventList: React.FC<{
  className?: string
  events: CalendarEvent[]
  /** The heading level of each month, one below the page's own heading */
  monthHeadingLevel?: 'h2' | 'h3'
  now?: Date
}> = ({ className, events, monthHeadingLevel: Month = 'h2', now }) => {
  const itemLevel = Month === 'h2' ? 'h3' : 'h4'
  return (
    <div className={cn('space-y-10', className)}>
      {groupEventsByMonth(events, now).map((month) => (
        <section aria-labelledby={`events-${month.key}`} key={month.key}>
          <Month className="text-2xl font-semibold" id={`events-${month.key}`}>
            {month.label}
          </Month>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {month.events.map((event) => (
              <EventItem event={event} headingLevel={itemLevel} key={event.id} now={now} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * The church calendar's upcoming events, read through the cache (at most every 15 minutes), or a
 * friendly note when the calendar can't be read. Give `limit` to show only the next few, as the
 * home page can.
 */
export const UpcomingEvents: React.FC<{ className?: string; limit?: number }> = async ({
  className,
  limit,
}) => {
  const all = await getUpcomingEvents()
  if (!all) {
    return (
      <p className={className} role="status">
        We can’t show the calendar right now. Please check back soon, or call the church office to
        ask what is coming up.
      </p>
    )
  }
  const events = limit ? all.slice(0, limit) : all
  if (events.length === 0) {
    return (
      <p className={className} role="status">
        There are no upcoming events on the calendar right now. Please check back soon.
      </p>
    )
  }
  return <EventList className={className} events={events} />
}
