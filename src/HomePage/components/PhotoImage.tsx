import React from 'react'

import { Media } from '@/components/Media'

import type { Photo } from '@/utilities/mediaPhoto'

/** A photo that fills its (positioned) parent, cropped to fit, from Media or a built-in picture */
export const PhotoImage: React.FC<{
  photo: Photo
  sizes: string
  /** A built-in photo's: under the navy overlay or small, so 75 is plenty */
  quality?: number
  /** Loaded at once: only for the photo at the top of the page */
  preload?: boolean
}> = ({ photo, sizes, quality = 75, preload }) => (
  <Media
    alt={photo.alt}
    className="absolute inset-0"
    fill
    imgClassName="object-cover"
    position={photo.position}
    preload={preload}
    quality={quality}
    resource={photo.media}
    size={sizes}
    src={photo.media ? undefined : photo.image}
  />
)
