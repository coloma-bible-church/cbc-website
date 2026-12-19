import Link from '@/components/Link'
import React from 'react'

import { type EventDay, groupEventsByMonth, monthLabel } from '@/events/group'
import { linkifyText } from '@/events/linkify'
import { dayAnchor, eventsMonthPath, eventsYearPath, thisMonth } from '@/events/month'
import {
  type CalendarEvent,
  eventEndDay,
  eventStartDay,
  eventStartsAt,
  formatDay,
  formatEventDate,
  formatEventTime,
  formatTimeOfDay,
  localTime,
} from '@/google/events'
import { getUpcomingEvents } from '@/google/upcomingEvents'
import { localDate } from '@/sermons/services'
import { cn } from '@/utilities/ui'
import { CanceledBadge, CanceledNotice } from './Canceled'
import { WeeklyServices } from './WeeklyServices'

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

// "Moved from Wednesday, November 25", or "Moved from 6:30 pm" when it's still that day
function movedFromText(event: CalendarEvent, now?: Date): string {
  const from = event.movedFrom!
  const allDay = from.length === 10
  const day = allDay ? from : localDate(from)
  return allDay || day !== eventStartDay(event)
    ? `Moved from ${formatDay(day, now)}`
    : `Moved from ${formatTimeOfDay(localTime(from))}`
}

/** An event's title, times, place and description; a canceled one says so, its title struck */
export const EventDetails: React.FC<{
  event: CalendarEvent
  headingLevel: 'h3' | 'h4'
  now?: Date
  /** Under a heading for the day only, so an all-day event over several days says which */
  underDay?: boolean
}> = ({ event, headingLevel: Heading, now, underDay }) => {
  const severalDays = underDay && event.allDay && eventStartDay(event) !== eventEndDay(event)
  return (
    <>
      <Heading className="mt-1 font-sans text-xl font-semibold leading-snug">
        {event.canceled ? (
          <>
            <CanceledBadge />
            <span className="sr-only">: </span>
            <s className="decoration-2">{event.title}</s>
          </>
        ) : (
          event.title
        )}
      </Heading>
      <p className="mt-1 text-sm text-muted-foreground">
        {formatEventTime(event) ?? (severalDays ? formatEventDate(event, now) : 'All day')}
      </p>
      {event.movedFrom && <p className="mt-1 text-sm font-semibold">{movedFromText(event, now)}</p>}
      {event.location && !event.canceled && <p className="mt-1 text-sm">{event.location}</p>}
      {event.description && <Description text={event.description} />}
    </>
  )
}

export const EventItem: React.FC<{
  event: CalendarEvent
  headingLevel?: 'h3' | 'h4'
  now?: Date
}> = ({ event, headingLevel = 'h3', now }) => (
  <li className="py-5">
    <p className="text-sm font-medium text-accent-hover">
      <time dateTime={eventStartDay(event)}>{formatEventDate(event, now)}</time>
    </p>
    <EventDetails event={event} headingLevel={headingLevel} now={now} />
  </li>
)

/** Events grouped under a heading for each month, which links to the month's page */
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
          <Month className="text-h3 font-semibold" id={`events-${month.key}`}>
            <Link className="hover:underline" href={eventsMonthPath(month.key)}>
              {month.label}
            </Link>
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

/** A month's events under a heading for each day, each day a place the calendar's grid links to */
export const DayList: React.FC<{ className?: string; days: EventDay[]; now?: Date }> = ({
  className,
  days,
  now,
}) => (
  <ol className={cn('divide-y divide-border border-y border-border', className)}>
    {days.map(({ day, events }) => (
      <li
        className="-mx-3 scroll-mt-header px-3 py-5 target:bg-white"
        id={dayAnchor(day)}
        key={day}
      >
        <h3 className="font-sans text-sm font-medium text-accent-hover">
          <time dateTime={day}>{formatDay(day, now)}</time>
        </h3>
        <ul className="space-y-5">
          {events.map((event) => (
            <li key={event.id}>
              <EventDetails event={event} headingLevel="h4" now={now} underDay />
            </li>
          ))}
        </ul>
      </li>
    ))}
  </ol>
)

/** How far ahead /events calls out a canceled date, above everything else */
const NOTICE_DAYS = 21

// The canceled events among these that start within some days from now
function canceledWithin(events: CalendarEvent[], days: number, now = Date.now()) {
  return events.filter((event) => event.canceled && eventStartsAt(event) < now + days * 86_400_000)
}

export const CALENDAR_UNAVAILABLE =
  'We can’t show the calendar right now. Please check back soon, or call the church office to ask what is coming up.'

/**
 * The church calendar's coming events, from the calendar snapshot every events page shows (at most
 * 15 minutes old, src/google/calendarSnapshot.ts): canceled dates in the next few weeks, the weekly
 * services with the dates they aren't meeting (as on a month's and a year's page), then everything
 * else by month. Or a friendly note when the calendar can't be read.
 */
export const UpcomingEvents: React.FC<{ className?: string }> = async ({ className }) => {
  const upcoming = await getUpcomingEvents()
  if (!upcoming) {
    return (
      <p className={className} role="status">
        {CALENDAR_UNAVAILABLE}
      </p>
    )
  }
  const { events, notMeeting, weekly } = upcoming
  const canceledSoon = canceledWithin(events, NOTICE_DAYS)
  return (
    <div className={cn('space-y-10', className)}>
      {canceledSoon.length > 0 && <CanceledNotice events={canceledSoon} />}
      {weekly.length > 0 && <WeeklyServices notMeeting={notMeeting} services={weekly} />}
      {events.length > 0 ? (
        <EventList events={events} />
      ) : (
        <p role="status">
          There are no {weekly.length ? 'other ' : ''}upcoming events on the calendar right now.
          Please check back soon.
        </p>
      )}
    </div>
  )
}

/** Links to the calendar by month: this month's page, and this year's and next year's */
export const BrowseByMonth: React.FC<{ className?: string; now?: Date }> = ({ className, now }) => {
  const month = thisMonth(now)
  const year = Number(month.slice(0, 4))
  const link = 'underline underline-offset-2 hover:no-underline'
  return (
    <nav
      aria-label="Browse the calendar by month"
      className={cn('flex flex-wrap items-center gap-x-6 gap-y-3 text-sm', className)}
    >
      <span className="font-semibold">Browse by month:</span>
      <Link className={link} href={eventsMonthPath(month)}>
        {monthLabel(month)}
      </Link>
      {[year, year + 1].map((y) => (
        <Link className={link} href={eventsYearPath(y)} key={y}>
          All of {y}
        </Link>
      ))}
    </nav>
  )
}
