import type { StaticImageData } from 'next/image'
import React from 'react'

import { Media } from '@/components/Media'
import type { Media as MediaType } from '@/payload-types'
import { cn } from '@/utilities/ui'

type HeroProps = {
  /** The page's main heading, in Poppins SemiBold */
  heading: React.ReactNode
  /** The heading's level: the page's h1 unless the page has another */
  headingLevel?: 'h1' | 'h2'
  /** The photo behind, from the Media library… */
  media?: MediaType | number | null
  /** …or a picture imported into the code, with what it shows */
  image?: StaticImageData
  imageAlt?: string
  /** Under the heading: a sentence, buttons (Button, default or light variant) */
  children?: React.ReactNode
  /** Beside the heading on a wide hero, under it on a narrow one: e.g. the service times */
  aside?: React.ReactNode
  /** Above the heading: a breadcrumb or a label */
  eyebrow?: React.ReactNode
  /** Centers the heading and what's under it, as on the Sermons page */
  align?: 'start' | 'center'
  /** For inner pages: no minimum height, and less room above and below */
  compact?: boolean
  /** The heading's column, to line up with the page's body: e.g. mx-auto w-full max-w-[48rem] */
  innerClassName?: string
  className?: string
}

/**
 * The top of a page: a photo under navy at 75%, with the heading in white. It slides up under the
 * header, which is see-through at the top of the page and shows white over anything marked
 * data-header-overlay (globals.css, .site-header), so the photo starts at the very top. It's
 * 656px tall on the desktop frames, and shorter on a phone. Put it first on the page.
 */
export const Hero: React.FC<HeroProps> = ({
  heading,
  headingLevel: Heading = 'h1',
  media,
  image,
  imageAlt,
  children,
  aside,
  eyebrow,
  align = 'start',
  compact,
  innerClassName,
  className,
}) => {
  const hasChildren = React.Children.toArray(children).length > 0
  return (
    <section
      className={cn(
        'band-navy @container relative isolate -mt-header flex items-center overflow-hidden bg-navy pt-header text-white',
        compact ? 'min-h-0' : 'min-h-hero',
        // Centered with nothing under the heading: it sits in the middle of the whole frame, as designed
        align === 'center' && !hasChildren && !compact && 'pb-header',
        className,
      )}
      data-header-overlay
    >
      {(media || image) && (
        <Media
          alt={imageAlt}
          className="absolute inset-0 -z-20"
          fill
          imgClassName="object-cover"
          priority
          resource={media}
          size="100vw"
          src={image}
        />
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-navy/75" />

      <div className={cn('container', compact ? 'py-8 md:py-12' : 'py-section')}>
        <div
          className={cn(
            'grid gap-10',
            aside && '@4xl:grid-cols-[minmax(0,1fr)_auto] @4xl:items-center',
            innerClassName,
          )}
        >
          <div className={cn('max-w-[40rem]', align === 'center' && 'mx-auto text-center')}>
            {eyebrow && <div className="mb-4 text-sm text-white/85">{eyebrow}</div>}
            <Heading className="text-h1 font-heading font-semibold text-white">{heading}</Heading>
            {hasChildren && <div className="mt-6 grid gap-6 text-lead">{children}</div>}
          </div>
          {aside && <div>{aside}</div>}
        </div>
      </div>
    </section>
  )
}
