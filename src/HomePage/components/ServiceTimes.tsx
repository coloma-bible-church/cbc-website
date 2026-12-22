import React from 'react'

import { type ServiceTime, ServiceTimeList } from '@/components/ServiceTimes'
import { cn } from '@/utilities/ui'

/**
 * The service times in the top corner of the hero on a wide screen, and under the buttons on a
 * narrow one: the About page's services, each with its day and time from the church's calendar,
 * one to a line ("Morning Worship · Sun 11:00 am"), as the Contact page lists them. White on the
 * photo. Nothing when there are none (the website has never read the calendar).
 */
export const ServiceTimes: React.FC<{ times: ServiceTime[]; className?: string }> = ({
  times,
  className,
}) => {
  if (times.length === 0) return null
  return (
    <div className={cn('text-center text-sm leading-[1.4] text-white xl:text-left', className)}>
      {/* Manrope SemiBold, as the frame draws it, not the headings' Poppins */}
      <h2 className="font-sans font-semibold">Service Times</h2>
      {/* A little room between services, so a title that wraps still reads as one */}
      <ServiceTimeList
        className="mt-1 grid gap-1"
        // White like the rest, on the photo. Centered with the lines above it on a narrow screen,
        // its icon then in the line with the first word, not out at the far left of wrapped words.
        noteClassName="max-xl:block max-xl:*:inline max-xl:[&>svg]:mt-0 max-xl:[&>svg]:mr-2 max-xl:[&>svg]:align-[-0.125em]"
        services={times}
      />
    </div>
  )
}
