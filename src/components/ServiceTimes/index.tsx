import React from 'react'

import { ServiceChangeNote } from '@/components/Events/ServiceChangeNote'
import { dotted } from '@/components/Sermons/Dot'
import type { ServiceChange } from '@/events/arrange'

/**
 * One service as a page lists it: its title, its day and time ("Sun 11:00 am", serviceDayTime),
 * and what's different about its next date: canceled, moved or elsewhere
 */
export type ServiceTime = { title: string; when: string; changes?: ServiceChange[] }

/**
 * The church's weekly services, one to a line: "Morning Worship · Sun 11:00 am". The home page's
 * Service Times and the Contact page's "Join us" both list them with this, so they read alike, word
 * for word (serviceLine in src/events/weekly.ts writes the same line as plain text). A narrow line
 * wraps within the title, never inside the day and time, and screen readers skip the dot. A service
 * whose next date is canceled, moved or elsewhere says so under its line, in the same list item. Styled by where it's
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
      {services.map(({ title, when, changes = [] }, index) => (
        <li key={`${title}-${index}`}>
          {dotted([
            title,
            <span className="whitespace-nowrap" key="when">
              {when}
            </span>,
          ])}
          {changes.map((change) => (
            <ServiceChangeNote change={change} className={noteClassName} key={change.day} />
          ))}
        </li>
      ))}
    </ul>
  )
}
