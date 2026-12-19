import type { StaticImageData } from 'next/image'
import React from 'react'

import { Media } from '@/components/Media'
import { Section, type Band } from '@/components/Section'
import type { Media as MediaType } from '@/payload-types'
import { cn } from '@/utilities/ui'

/**
 * How wide the photo is drawn, for the browser to fetch a copy at least that wide. Below lg, the
 * whole width: the box (393:189) is wider for its height than a photo, which fills it across. From
 * lg up the box is half the width but at least 39.625rem tall, taller than a photo's shape there,
 * so object-cover draws a 3:2 photo (as most are) about 59.4rem wide, wider than half the screen
 * until it's 120rem (1920 pixels) wide.
 */
const PHOTO_SIZES = '(min-width: 120rem) 50vw, (min-width: 64rem) 60rem, 100vw'

/**
 * A photo beside words, half and half on a wide screen, and the photo (cropped wide) above the
 * words on a narrow one. The words sit on the band's color.
 */
export const Split: React.FC<{
  /** The photo, from the Media library… */
  media?: MediaType | null
  /** …or a picture imported into the code */
  image?: StaticImageData
  /** What the photo shows; empty if it's only decoration */
  alt?: string
  /** The photo's focal point, as CSS object-position: "50% 30%" */
  position?: string
  /** Which side the photo is on, on a wide screen */
  imageSide?: 'left' | 'right'
  band?: Band
  'aria-labelledby'?: string
  className?: string
  children: React.ReactNode
}> = ({
  media,
  image,
  alt = '',
  position,
  imageSide = 'left',
  band = 'off-white',
  className,
  children,
  ...props
}) => (
  <Section
    aria-labelledby={props['aria-labelledby']}
    band={band}
    className={className}
    contained={false}
    spaced={false}
  >
    <div className="grid lg:grid-cols-2">
      <div
        className={cn(
          'relative aspect-[393/189] lg:aspect-auto lg:min-h-[39.625rem]',
          imageSide === 'right' && 'lg:order-last',
        )}
      >
        {(media || image) && (
          <Media
            alt={alt}
            className="absolute inset-0"
            fill
            imgClassName="object-cover"
            position={position}
            quality={75}
            resource={media}
            size={PHOTO_SIZES}
            src={media ? undefined : image}
          />
        )}
      </div>
      <div
        className={cn(
          'flex items-center px-4 py-12 text-center lg:py-16 lg:text-left',
          imageSide === 'left'
            ? 'lg:pr-8 lg:pl-16 xl:pl-[8.75rem]'
            : 'lg:pr-16 lg:pl-16 xl:pr-[8.75rem]',
        )}
      >
        <div className="mx-auto w-full max-w-[28.875rem] lg:mx-0">{children}</div>
      </div>
    </div>
  </Section>
)
