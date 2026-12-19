import React from 'react'

import { dotted } from '@/components/Sermons/SermonCard'

/** One service as a page lists it: its title, and its day and time ("Sun 11:00 am", serviceDayTime) */
export type ServiceTime = { title: string; when: string }

/**
 * The church's weekly services, one to a line: "Morning Worship · Sun 11:00 am". The home page's
 * Service Times and the Contact page's "Join us" both list them with this, so they read alike, word
 * for word (serviceLine in src/events/weekly.ts writes the same line as plain text). A narrow line
 * wraps within the title, never inside the day and time, and screen readers skip the dot. Styled by
 * where it's shown; nothing at all when there are no services.
 */
export const ServiceTimeList: React.FC<{ className?: string; services: ServiceTime[] }> = ({
  className,
  services,
}) => {
  if (services.length === 0) return null
  return (
    <ul className={className}>
      {services.map(({ title, when }, index) => (
        <li key={`${title}-${index}`}>
          {dotted([
            title,
            <span className="whitespace-nowrap" key="when">
              {when}
            </span>,
          ])}
        </li>
      ))}
    </ul>
  )
}
