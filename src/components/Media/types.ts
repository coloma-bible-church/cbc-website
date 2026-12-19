import type { StaticImageData } from 'next/image'
import type { ElementType, Ref } from 'react'

import type { Media as MediaType } from '@/payload-types'

export interface Props {
  alt?: string
  className?: string
  /** Decoration only: an empty alt, whatever the Media item's alt text says (a hero's photo) */
  decorative?: boolean
  fill?: boolean // images only: fills its positioned parent, as next/image's fill
  htmlElement?: ElementType | null
  pictureClassName?: string
  imgClassName?: string
  onClick?: () => void
  onLoad?: () => void
  loading?: 'lazy' | 'eager' // images only
  priority?: boolean // images only: the old name of preload
  preload?: boolean // images only: the page's main photo, fetched first
  quality?: number // built-in photos only (next/image), 1 to 100: Next.js' 75 unless given (next.config.ts lists the allowed ones)
  position?: string // images only, with fill: the photo's focal point, as object-position
  ref?: Ref<HTMLImageElement | HTMLVideoElement | null>
  resource?: MediaType | string | number | null // for Payload media
  size?: string // images only: the img's sizes, the width it's shown at for each screen width
  src?: StaticImageData // for static media
  videoClassName?: string
}
