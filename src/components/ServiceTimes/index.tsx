import React from 'react'

import { ServiceChangeNote } from '@/components/Events/ServiceChangeNote'
import type { ServiceChange } from '@/events/arrange'
import { cn } from '@/utilities/ui'

/**
 * One service as a page lists it: its title, its day and time ("Sun 11:00 am", serviceDayTime),
 * and what's different about its next date: canceled, moved or elsewhere
 */
export type ServiceTime = { title: string; when: string; changes?: ServiceChange[] }

/**
 * The church's weekly services, their days and times in one column and their titles in the next:
 * "Sun 11:00 am  Morning Worship". The home page's Service Times and the Contact page's "Join us"
 * both list them with this, so they read alike. A long title wraps under itself, never under the
 * times. A service whose next date is canceled, moved or elsewhere says so under its title. Styled
 * by where it's shown; nothing at all when there are no services.
 */
export const ServiceTimeList: React.FC<{
  className?: string
  noteClassName?: string
  services: ServiceTime[]
}> = ({ className, noteClassName, services }) => {
  if (services.length === 0) return null
  return (
    <ul className={cn('grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3', className)}>
      {services.map(({ title, when, changes = [] }, index) => (
        <li className="col-span-2 grid grid-cols-subgrid" key={`${title}-${index}`}>
          <span>{when}</span>{' '}
          <div className="text-balance">
            {title}
            {changes.map((change) => (
              <ServiceChangeNote
                change={change}
                className={cn('mt-1', noteClassName)}
                key={change.day}
              />
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}
