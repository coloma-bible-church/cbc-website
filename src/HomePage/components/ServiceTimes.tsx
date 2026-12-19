import React from 'react'

import { cn } from '@/utilities/ui'

import type { HomeServiceTime } from '../types'

/**
 * The service times in the top corner of the hero on a wide screen, and under the buttons on a
 * narrow one. White on the photo. Nothing if Site settings has none.
 */
export const ServiceTimes: React.FC<{ times: HomeServiceTime[]; className?: string }> = ({
  times,
  className,
}) => {
  if (times.length === 0) return null
  return (
    <div className={cn('text-center text-sm leading-[1.4] text-white xl:text-left', className)}>
      {/* Manrope SemiBold, as the frame draws it, not the headings' Poppins */}
      <h2 className="font-sans font-semibold">Service Times</h2>
      <ul className="mt-1">
        {times.map((service, index) => (
          <li key={`${service.name}-${index}`}>
            {service.name} {service.time}
          </li>
        ))}
      </ul>
    </div>
  )
}
