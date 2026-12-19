import type { StaticImageData } from 'next/image'
import type { ElementType } from 'react'

import type { Media as MediaType } from '@/payload-types'

export interface Props {
  alt?: string
  className?: string
  /** Decoration only: an empty alt, whatever the Media item's alt text says (a hero's photo) */
  decorative?: boolean
  fill?: boolean // fills its positioned parent, as next/image's fill
  htmlElement?: ElementType | null
  pictureClassName?: string
  imgClassName?: string
  loading?: 'lazy' | 'eager'
  preload?: boolean // the page's main photo, fetched first
  quality?: number // built-in photos only (next/image), 1 to 100: Next.js' 75 unless given (next.config.ts lists the allowed ones)
  position?: string // with fill: the photo's focal point, as object-position
  resource?: MediaType | string | number | null // for Payload media
  size?: string // the img's sizes, the width it's shown at for each screen width
  src?: StaticImageData // for static media
}
