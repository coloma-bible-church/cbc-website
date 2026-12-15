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
} from '@/google/events'
import { cn } from '@/utilities/ui'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// "from January 3", "through March 21", or both: when a service starts or stops within what's
// shown, if it does
function range({ from, through }: WeeklyService, now?: Date): string {
  return [
    from && `from ${formatShortDay(from, now)}`,
    through && `through ${formatShortDay(through, now)}`,
  ]
    .filter(Boolean)
    .join(' ')
}

// "Sunday School 9:45 AM", with its range when the day's services don't share one
const serviceText = (service: WeeklyService, now: Date | undefined, shared: boolean) => {
  const text = `${service.title} ${service.time ? formatTimeOfDay(service.time) : 'all day'}`
  return !shared && range(service, now) ? `${text} (${range(service, now)})` : text
}

type NotMeeting = { day: string; titles: string[] }

// A day's canceled dates, by date: naming the services only when some of that day's still meet
function notMeetingDays(
  weekday: number,
  services: WeeklyService[],
  notMeeting: CalendarEvent[],
): NotMeeting[] {
  const days: NotMeeting[] = []
  for (const event of notMeeting) {
    const day = eventStartDay(event)
    if (weekdayOf(day) !== weekday) continue
    const entry = days.find((d) => d.day === day)
    if (entry) entry.titles.push(event.title)
    else days.push({ day, titles: [event.title] })
  }
  return days.map(({ day, titles }) =>
    services.every((service) => titles.includes(service.title))
      ? { day, titles: [] }
      : { day, titles },
  )
}

/**
 * The services that meet every week, once, a day of the week at a time: "Every Sunday: Sunday
 * School 9:45 AM, …". Give notMeeting to say under each day which dates it doesn't meet.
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
      <h2 className="text-2xl font-semibold" id="every-week">
        Every week
      </h2>
      <ul className="mt-3 space-y-3">
        {weekdays.map((weekday) => {
          const day = services.filter((service) => service.weekday === weekday)
          // "Every Sunday from January 3: …" when they all start (or stop) together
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
                    Not meeting <time dateTime={date}>{formatDay(date, now)}</time>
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
