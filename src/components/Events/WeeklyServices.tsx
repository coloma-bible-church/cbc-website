import { CalendarX2 } from 'lucide-react'
import React from 'react'

import type { WeeklyService } from '@/events/arrange'
import { weekdayOf } from '@/events/month'
import {
  type CalendarEvent,
  eventStartDay,
  formatDay,
  formatShortDay,
  formatTimeOfDay,
  localTime,
} from '@/google/events'
import { cn } from '@/utilities/ui'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// "through March 21", when a service stops within what's shown. When one began isn't said: a
// series' first date is when someone put it on the calendar, not when the church began meeting.
const range = ({ through }: WeeklyService, now?: Date): string =>
  through ? `through ${formatShortDay(through, now)}` : ''

// "Sunday School 9:45 am", with its range when the day's services don't share one
const serviceText = (service: WeeklyService, now: Date | undefined, shared: boolean) => {
  const text = `${service.title} ${service.time ? formatTimeOfDay(service.time) : 'all day'}`
  return !shared && range(service, now) ? `${text} (${range(service, now)})` : text
}

type NotMeeting = { day: string; titles: string[] }

// "Wednesday, December 23", with a no-break space keeping the month with its day: a narrow screen
// may wrap after the weekday, but never leaves "December" at the end of a line and "23" on the next
const dayUnbroken = (day: string, now?: Date) => formatDay(day, now).replace(/ (\d)/, '\u00a0$1')

// A canceled date's place in its day, to tell it from a service of the same title at another time
const timeOf = (event: CalendarEvent) => (event.allDay ? null : localTime(event.start))

// A day's canceled dates, by date: naming the services only when some of that day's still meet
function notMeetingDays(
  weekday: number,
  services: WeeklyService[],
  notMeeting: CalendarEvent[],
): NotMeeting[] {
  const days: { day: string; events: CalendarEvent[] }[] = []
  for (const event of notMeeting) {
    const day = eventStartDay(event)
    if (weekdayOf(day) !== weekday) continue
    const entry = days.find((d) => d.day === day)
    if (entry) entry.events.push(event)
    else days.push({ day, events: [event] })
  }
  return days.map(({ day, events }) => {
    // Every service that day is called off when each (title, time) has a canceled date
    const all = services.every((service) =>
      events.some((event) => event.title === service.title && timeOf(event) === service.time),
    )
    return { day, titles: all ? [] : events.map((event) => event.title) }
  })
}

/**
 * The services that meet every week, once, a day of the week at a time: "Every Sunday: Sunday
 * School 9:45 am, …". Give notMeeting to say under each day which dates it doesn't meet.
 */
export const WeeklyServices: React.FC<{
  className?: string
  notMeeting?: CalendarEvent[]
  /** Dates in another year than this one are written with it */
  now?: Date
  services: WeeklyService[]
}> = ({ className, notMeeting = [], now, services }) => {
  const weekdays = [...new Set(services.map((service) => service.weekday))]
  return (
    <section
      aria-labelledby="every-week"
      className={cn('border border-navy/15 bg-white p-5 md:p-6', className)}
    >
      <h2 className="text-h3 font-semibold" id="every-week">
        Every week
      </h2>
      <ul className="mt-3 space-y-3">
        {weekdays.map((weekday) => {
          const day = services.filter((service) => service.weekday === weekday)
          // "Every Wednesday through May 26: …" when they all stop together
          const shared = day.every((service) => range(service, now) === range(day[0], now))
          const when = shared && range(day[0], now)
          return (
            <li key={weekday}>
              <p>
                <span className="font-semibold">
                  Every {WEEKDAYS[weekday]}
                  {when && ` ${when}`}:
                </span>{' '}
                {day.map((service) => serviceText(service, now, shared)).join(', ')}
              </p>
              {notMeetingDays(weekday, day, notMeeting).map(({ day: date, titles }) => (
                <p
                  className="mt-1 flex items-start gap-2 font-semibold text-accent-hover"
                  key={date}
                >
                  <CalendarX2 aria-hidden="true" className="mt-[0.3em] size-4 shrink-0" />
                  <span>
                    Not meeting <time dateTime={date}>{dayUnbroken(date, now)}</time>
                    {titles.length > 0 && `: ${titles.join(', ')}`}
                  </span>
                </p>
              ))}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
