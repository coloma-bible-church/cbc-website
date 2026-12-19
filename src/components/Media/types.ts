import type { StaticImageData } from 'next/image'
import type { ElementType, Ref } from 'react'

import type { Media as MediaType } from '@/payload-types'

export interface Props {
  alt?: string
  className?: string
  /** Decoration only: an empty alt, whatever the Media item's alt text says (a hero's photo) */
  decorative?: boolean
  fill?: boolean // for NextImage only
  htmlElement?: ElementType | null
  pictureClassName?: string
  imgClassName?: string
  onClick?: () => void
  onLoad?: () => void
  loading?: 'lazy' | 'eager' // for NextImage only
  priority?: boolean // for NextImage only: the old name of preload
  preload?: boolean // for NextImage only: the page's main photo, loaded first
  quality?: number // for NextImage only, 1 to 100: 100 unless given (next.config.ts lists the allowed ones)
  position?: string // for NextImage only, with fill: the photo's focal point, as object-position
  ref?: Ref<HTMLImageElement | HTMLVideoElement | null>
  resource?: MediaType | string | number | null // for Payload media
  size?: string // for NextImage only
  src?: StaticImageData // for static media
  videoClassName?: string
}
