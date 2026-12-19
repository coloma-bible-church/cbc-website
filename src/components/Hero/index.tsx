import type { StaticImageData } from 'next/image'
import React from 'react'

import { Media } from '@/components/Media'
import type { Media as MediaType } from '@/payload-types'
import type { Photo } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

type HeroProps = {
  /** The page's main heading, in Poppins SemiBold */
  heading: React.ReactNode
  /** The heading's level: the page's h1 unless the page has another */
  headingLevel?: 'h1' | 'h2'
  /**
   * A page's photo, as the fixed pages' globals give it (Home, About, Sermons, Resources, Contact)
   * or a page's heading in Pages: from Media or built in, at its focal point. It stands in for
   * media, image and imagePosition.
   */
  photo?: Photo
  /**
   * The photo behind, from the Media library… Whichever it is, it's decoration, with an empty
   * alt (not Media's alt text), since the heading says what the page is.
   */
  media?: MediaType | number | null
  /** …or a picture imported into the code */
  image?: StaticImageData
  /** Under the heading: a sentence, buttons (Button, default or light variant) */
  children?: React.ReactNode
  /** Beside the heading on a wide hero, under it on a narrow one: e.g. the service times */
  aside?: React.ReactNode
  /**
   * Where the aside goes on a wide hero: beside the heading (the default), or up in the top right,
   * level with the header's logo and to the right of its menu (the Home page's service times, from
   * xl up). Below that it sits under the buttons either way.
   */
  asidePlacement?: 'beside' | 'corner'
  /** A centered row of buttons, 20px under the heading */
  actions?: React.ReactNode
  /**
   * A built-in photo's quality, 1 to 100: 75 unless given, as a photo under the navy doesn't need
   * 100. A photo from Media is shown as Payload stored it.
   */
  imageQuality?: number
  /** The photo's focal point, as CSS object-position: "50% 30%" */
  imagePosition?: string
  /**
   * How the navy meets the photo: multiplied into it (the default with a photo, which a plain
   * overlay leaves hazy), or laid over it (the default without one, as navy multiplied into the
   * navy behind turns near-black)
   */
  overlay?: 'multiply' | 'normal'
  /** Above the heading: a breadcrumb or a label */
  eyebrow?: React.ReactNode
  /** Centers the heading and what's under it, as on the Sermons page */
  align?: 'start' | 'center'
  /** For inner pages: no minimum height, and less room above and below */
  compact?: boolean
  /**
   * A heading alone over a photo (Sermons, Resources, Contact): the full hero's height from lg up,
   * with the heading in the middle of it, and short on a phone, as a heading alone doesn't need
   * Home's height. Use it with align="center" and nothing under the heading.
   */
  short?: boolean
  /** The heading's column, to line up with the page's body: e.g. mx-auto w-full max-w-[48rem] */
  innerClassName?: string
  className?: string
}

/**
 * How wide a full hero's photo is drawn, for the browser to fetch a copy at least that wide. On a
 * phone the hero is taller than a photo's shape (min-h-hero: 21.6875rem at 360 pixels wide), so
 * object-cover draws a 3:2 photo (as most are) 1.5 times as wide as the hero is tall: about 145vw
 * up to 30rem, 120vw up to 40rem, and no wider than the screen from there. A short or compact
 * hero is low enough on a phone that the screen's width is near enough.
 */
const FULL_HERO_SIZES = '(min-width: 40rem) 100vw, (min-width: 30rem) 120vw, 145vw'

/**
 * The top of a page: a photo under navy at 75%, with the heading in white. It slides up under the
 * header, which is see-through at the top of the page and shows white over anything marked
 * data-header-overlay (globals.css, .site-header), so the photo starts at the very top. It's
 * 656px tall on the desktop frames, and shorter on a phone. Put it first on the page.
 */
export const Hero: React.FC<HeroProps> = ({
  heading,
  headingLevel: Heading = 'h1',
  photo,
  media: mediaProp,
  image: imageProp,
  children,
  aside,
  asidePlacement = 'beside',
  actions,
  imageQuality = 75,
  imagePosition: imagePositionProp,
  overlay: overlayProp,
  eyebrow,
  align = 'start',
  compact,
  short,
  innerClassName,
  className,
}) => {
  // A page's photo: from Media if it has one, else the built-in picture (a src wins over Media)
  const media = photo ? photo.media : mediaProp
  const image = photo ? (photo.media ? undefined : photo.image) : imageProp
  const imagePosition = photo ? photo.position : imagePositionProp
  const overlay = overlayProp ?? (media || image ? 'multiply' : 'normal')
  // A short hero has a compact hero's padding, and heights of its own
  const tight = compact || short
  const hasChildren = React.Children.toArray(children).length > 0
  const hasBelow = hasChildren || Boolean(actions)
  const corner = Boolean(aside) && asidePlacement === 'corner'
  return (
    <section
      className={cn(
        'band-navy @container relative isolate -mt-header flex items-center overflow-hidden bg-navy pt-header text-white',
        // A short hero's heading sits in the middle of the whole frame, which is 280px on a phone
        short ? 'min-h-[17.5rem] pb-header lg:min-h-hero' : compact ? 'min-h-0' : 'min-h-hero',
        // Centered with nothing under the heading: it sits in the middle of the whole frame, as designed
        align === 'center' && !hasBelow && !tight && 'pb-header',
        className,
      )}
      data-header-overlay
    >
      {(media || image) && (
        <Media
          className="absolute inset-0 -z-20"
          decorative
          fill
          imgClassName="object-cover"
          position={imagePosition}
          preload
          quality={imageQuality}
          resource={media}
          size={tight ? '100vw' : FULL_HERO_SIZES}
          src={image}
        />
      )}
      <div
        aria-hidden
        className={cn(
          'absolute inset-0 -z-10 bg-navy/75',
          overlay === 'multiply' && 'mix-blend-multiply',
        )}
      />

      <div className={cn('container', tight ? 'py-8 md:py-12' : 'py-section')}>
        <div
          className={cn(
            'grid gap-10',
            aside && !corner && '@4xl:grid-cols-[minmax(0,1fr)_auto] @4xl:items-center',
            innerClassName,
          )}
        >
          <div className={cn('max-w-[40rem]', align === 'center' && 'mx-auto text-center')}>
            {eyebrow && <div className="mb-4 text-sm text-white/85">{eyebrow}</div>}
            <Heading className="text-h1 font-heading font-semibold text-balance text-white">
              {heading}
            </Heading>
            {hasChildren && <div className="mt-6 grid gap-6 text-lead">{children}</div>}
            {actions && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-6 md:gap-12">
                {actions}
              </div>
            )}
            {corner && <div className="mt-8 xl:hidden">{aside}</div>}
          </div>
          {aside && !corner && <div>{aside}</div>}
        </div>
      </div>
      {corner && (
        // In a box as wide as the header's 1440px frame, centered as the header's menu is, so it
        // starts where the frame draws it (x 1145 of 1440) and stays beside the menu on a wider
        // screen rather than drifting to the window's edge. The box is 90rem, not 1440px, so it
        // grows with a larger default text size as the xl breakpoint and the menu do; at a fixed
        // 1440px the menu would run into the service times at 200% text
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 mx-auto hidden max-w-[90rem] xl:block">
          <div className="pointer-events-auto absolute top-[2.0625rem] left-[79.5%] w-max max-w-[13rem]">
            {aside}
          </div>
        </div>
      )}
    </section>
  )
}
