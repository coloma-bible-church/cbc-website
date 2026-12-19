import { X } from 'lucide-react'
import React from 'react'

import { type EventDay, monthLabel } from '@/events/group'
import { dayAnchor, monthWeeks } from '@/events/month'
import { WEEKDAYS } from '@/utilities/churchTime'
import { countOf } from '@/utilities/format'
import { cn } from '@/utilities/ui'

// What a day holds, for screen readers: "2 events", "1 event, 1 canceled"
function holds(events: EventDay['events']): string {
  const canceled = events.filter((event) => event.canceled).length
  const others = events.length - canceled
  return [others && countOf(others, 'event'), canceled && `${canceled} canceled`]
    .filter(Boolean)
    .join(', ')
}

const Dot = () => (
  <span className="block size-1.5 rounded-full bg-accent forced-colors:bg-[CanvasText] forced-colors:forced-color-adjust-none" />
)
const Cross = () => <X className="size-2.5 text-accent-hover" strokeWidth={4} />

/**
 * A small calendar of the month, the church's week starting on Sunday: each day with events has a
 * dot (a cross for a canceled one) and links to that day in the list below. Today is ringed.
 */
export const MonthCalendar: React.FC<{
  className?: string
  /** The month's events by day, as the list shows them */
  days: EventDay[]
  /** YYYY-MM */
  month: string
  /** Today in Coloma, YYYY-MM-DD */
  today: string
}> = ({ className, days, month, today }) => {
  const byDay = new Map(days.map(({ day, events }) => [day, events]))
  const monthName = monthLabel(month).split(' ')[0]
  const anyCanceled = days.some(({ events }) => events.some((event) => event.canceled))
  const anyEvents = days.some(({ events }) => events.some((event) => !event.canceled))
  return (
    <div className={cn('w-full max-w-[19rem]', className)}>
      <table className="w-full table-fixed border-collapse text-center text-sm">
        <caption className="sr-only">{monthLabel(month)}</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th
                className="pb-2 text-sm font-semibold text-muted-foreground"
                key={name}
                scope="col"
              >
                <span aria-hidden="true">{name.slice(0, 3)}</span>
                <span className="sr-only">{name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week, row) => (
            <tr key={row}>
              {week.map((day, column) => {
                if (!day) return <td key={column} />
                const events = byDay.get(day) ?? []
                const number = Number(day.slice(8))
                const current = day === today ? 'date' : undefined
                const box = cn(
                  'mx-auto flex size-10 flex-col items-center justify-center rounded-full',
                  current && 'border-2 border-navy',
                )
                return (
                  <td className="py-0.5" key={day}>
                    {events.length ? (
                      <a
                        aria-current={current}
                        // "January 17: 2 events", which begins with the day it shows
                        aria-label={`${monthName} ${number}: ${holds(events)}`}
                        className={cn(box, 'font-semibold hover:bg-navy/10')}
                        href={`#${dayAnchor(day)}`}
                      >
                        {number}
                        <span aria-hidden="true" className="flex h-2.5 items-center gap-0.5">
                          {events.some((event) => !event.canceled) && <Dot />}
                          {events.some((event) => event.canceled) && <Cross />}
                        </span>
                      </a>
                    ) : (
                      <span aria-current={current} className={cn(box, 'text-muted-foreground')}>
                        {number}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {(anyEvents || anyCanceled) && (
        <p aria-hidden="true" className="mt-2 flex gap-5 text-sm text-muted-foreground">
          {anyEvents && (
            <span className="flex items-center gap-1.5">
              <Dot /> Events
            </span>
          )}
          {anyCanceled && (
            <span className="flex items-center gap-1.5">
              <Cross /> Canceled
            </span>
          )}
        </p>
      )}
    </div>
  )
}
