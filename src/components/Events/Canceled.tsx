import { CalendarX2 } from 'lucide-react'
import React from 'react'

import {
  type CalendarEvent,
  eventStartDay,
  formatEventDate,
  formatEventTime,
} from '@/google/events'
import { cn } from '@/utilities/ui'

/** "Canceled", in words as well as color, before a canceled event's struck-out title */
export const CanceledBadge: React.FC = () => (
  <span className="mr-2 inline-block rounded-[3px] bg-accent-hover px-1.5 py-0.5 align-[0.15em] font-sans text-sm font-bold tracking-wider text-white uppercase">
    Canceled
  </span>
)

/** The canceled dates of the next few weeks, called out at the top of /events */
export const CanceledNotice: React.FC<{ className?: string; events: CalendarEvent[] }> = ({
  className,
  events,
}) => (
  <aside
    aria-labelledby="canceled-soon"
    className={cn('border border-l-4 border-navy/15 border-l-accent-hover bg-white p-5', className)}
  >
    <h2 className="flex items-center gap-2 text-h3 font-semibold" id="canceled-soon">
      <CalendarX2 aria-hidden="true" className="size-[0.8em] shrink-0 text-accent-hover" />
      Canceled
    </h2>
    <ul className="mt-3 space-y-2">
      {events.map((event) => {
        const time = formatEventTime(event)
        return (
          <li key={event.id}>
            <time className="font-semibold" dateTime={eventStartDay(event)}>
              {formatEventDate(event)}
            </time>
            : {event.title}
            {time && <span className="text-muted-foreground">, {time}</span>}
          </li>
        )
      })}
    </ul>
  </aside>
)
