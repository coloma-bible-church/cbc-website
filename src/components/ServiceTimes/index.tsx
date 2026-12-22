import React from 'react'

import { NotMeetingNote } from '@/components/Events/NotMeetingNote'
import { dotted } from '@/components/Sermons/Dot'

/**
 * One service as a page lists it: its title, its day and time ("Sun 11:00 am", serviceDayTime),
 * and the day (YYYY-MM-DD) of its next date when that one is canceled
 */
export type ServiceTime = { title: string; when: string; notMeeting?: string }

/**
 * The church's weekly services, one to a line: "Morning Worship · Sun 11:00 am". The home page's
 * Service Times and the Contact page's "Join us" both list them with this, so they read alike, word
 * for word (serviceLine in src/events/weekly.ts writes the same line as plain text). A narrow line
 * wraps within the title, never inside the day and time, and screen readers skip the dot. A service
 * whose next date is canceled says so under its line, in the same list item. Styled by where it's
 * shown; nothing at all when there are no services.
 */
export const ServiceTimeList: React.FC<{
  className?: string
  noteClassName?: string
  services: ServiceTime[]
}> = ({ className, noteClassName, services }) => {
  if (services.length === 0) return null
  return (
    <ul className={className}>
      {services.map(({ title, when, notMeeting }, index) => (
        <li key={`${title}-${index}`}>
          {dotted([
            title,
            <span className="whitespace-nowrap" key="when">
              {when}
            </span>,
          ])}
          {notMeeting && <NotMeetingNote className={noteClassName} day={notMeeting} />}
        </li>
      ))}
    </ul>
  )
}
