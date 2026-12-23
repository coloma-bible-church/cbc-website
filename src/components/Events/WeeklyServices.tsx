import React from 'react'

import { changeOf, type ServiceChange, type WeeklyService } from '@/events/arrange'
import { type CalendarEvent, formatShortDay, formatTimeOfDay, localTime } from '@/google/events'
import { WEEKDAYS, weekdayIndex } from '@/utilities/churchTime'
import { cn } from '@/utilities/ui'
import { ServiceChangeNote } from './ServiceChangeNote'

// "through March 21", when a service stops within what's shown. When one began isn't said: a
// series' first date is when someone put it on the calendar, not when the church began meeting.
const range = ({ through }: WeeklyService, now?: Date): string =>
  through ? `through ${formatShortDay(through, now)}` : ''

// "Sunday School 9:45 am", with its range when the day's services don't share one
const serviceText = (service: WeeklyService, now: Date | undefined, shared: boolean) => {
  const text = `${service.title} ${service.time ? formatTimeOfDay(service.time) : 'all day'}`
  return !shared && range(service, now) ? `${text} (${range(service, now)})` : text
}

type Note = { change: ServiceChange; titles: string[] }

// A changed date's time as the series has it, to tell it from a service of the same title at
// another time
const dueTime = ({ occurrence }: CalendarEvent) => {
  const start = occurrence!.originalStart
  return start.length === 10 ? null : localTime(start)
}

// A service as a note names it: by its title, with its time when the day has another of that title
function named(event: CalendarEvent, services: WeeklyService[]): string {
  const time = dueTime(event)
  const shared = services.filter((service) => service.title === event.title).length > 1
  return shared && time ? `${event.title} ${formatTimeOfDay(time)}` : event.title
}

// A day of the week's notes, by date: the same thing said of several services is said once, naming
// them only when not every service of that day is among them
function notes(weekday: number, services: WeeklyService[], changes: CalendarEvent[]): Note[] {
  const said = new Map<string, { change: ServiceChange; events: CalendarEvent[] }>()
  for (const event of changes) {
    const change = changeOf(event)
    if (weekdayIndex(change.day) !== weekday) continue
    const key = JSON.stringify(change)
    const entry = said.get(key)
    if (entry) entry.events.push(event)
    else said.set(key, { change, events: [event] })
  }
  return [...said.values()]
    .sort((a, b) => a.change.day.localeCompare(b.change.day))
    .map(({ change, events }) => {
      const all = services.every((service) =>
        events.some((event) => event.title === service.title && dueTime(event) === service.time),
      )
      return { change, titles: all ? [] : events.map((event) => named(event, services)) }
    })
}

/**
 * The services that meet every week, once, a day of the week at a time: "Every Sunday: Sunday
 * School 9:45 am, …". Give changes to say under each day which dates are canceled, moved or
 * elsewhere.
 */
export const WeeklyServices: React.FC<{
  className?: string
  changes?: CalendarEvent[]
  /** Dates in another year than this one are written with it */
  now?: Date
  services: WeeklyService[]
}> = ({ changes = [], className, now, services }) => {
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
              {notes(weekday, day, changes).map(({ change, titles }) => (
                <ServiceChangeNote
                  change={change}
                  className="mt-1 text-accent-hover"
                  key={JSON.stringify([change, titles])}
                  now={now}
                  titles={titles}
                />
              ))}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
