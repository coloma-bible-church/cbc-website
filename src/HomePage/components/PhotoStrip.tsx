import React from 'react'

import { cn } from '@/utilities/ui'

import type { Photo } from '@/utilities/mediaPhoto'
import { PhotoImage } from './PhotoImage'

/**
 * Up to four photos in a row, on white. On a phone the row scrolls sideways, with the next photo
 * peeking in; from md up they share the width, and fewer than four are centered.
 */
export const PhotoStrip: React.FC<{ photos: Photo[] }> = ({ photos }) => {
  const shown = photos.slice(0, 4)
  if (shown.length === 0) return null
  return (
    <div className="band-off-white bg-white py-5 lg:py-6">
      <div
        aria-label="Photos"
        className={cn(
          'flex snap-x snap-mandatory justify-center-safe gap-4 overflow-x-auto px-2 [scroll-padding-inline:0.5rem] [--gap:1rem] md:snap-none md:overflow-visible md:px-4 lg:gap-(--gap) lg:px-[1.8125rem] lg:[--gap:2.375rem]',
        )}
        role="region"
        // Only a row that overflows a phone's width needs the keyboard to scroll it
        tabIndex={shown.length > 2 ? 0 : undefined}
      >
        {shown.map((photo, index) => (
          <div
            className="relative aspect-[4/3] w-[38vw] shrink-0 snap-start md:w-auto md:basis-[calc((100%-3*var(--gap))/4)]"
            key={index}
          >
            <PhotoImage photo={photo} sizes="(min-width: 48rem) 25vw, 38vw" />
          </div>
        ))}
      </div>
    </div>
  )
}
