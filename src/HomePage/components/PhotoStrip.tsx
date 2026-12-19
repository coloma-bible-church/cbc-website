import React from 'react'

import { PhotoImage } from '@/components/PhotoImage'
import type { Photo } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

/**
 * How wide each photo is drawn, for the browser to fetch a copy at least that wide: a little wider
 * than its 4:3 box, as object-cover draws a 3:2 photo (as most are) 1.125 times the box's width. On
 * a phone that's 38vw * 1.125, about 43vw; from md up the box is a little under a quarter of the
 * width, and the photo about a quarter, 25vw.
 */
const PHOTO_SIZES = '(min-width: 48rem) 25vw, 43vw'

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
            <PhotoImage photo={photo} sizes={PHOTO_SIZES} />
          </div>
        ))}
      </div>
    </div>
  )
}
