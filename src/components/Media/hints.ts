import { preconnect, preload } from 'react-dom'

import { mediaPublicOrigin } from '@/media/publicUrl'

/**
 * What the page's head tells the browser about a Media picture: to connect to the storage account
 * early, when the picture comes from there, and, for the picture at the top of the page, to fetch it
 * first, in the size the srcset and sizes pick. React puts each hint in the head once, however many
 * pictures ask for it.
 */
export function hintMediaImage({
  src,
  srcSet,
  sizes,
  first,
}: {
  src: string
  srcSet?: string
  sizes?: string
  /** The page's main picture, which the browser fetches before the rest */
  first?: boolean
}) {
  const origin = mediaPublicOrigin()
  if (origin && src.startsWith(`${origin}/`)) preconnect(origin)
  if (first) {
    preload(src, {
      as: 'image',
      fetchPriority: 'high',
      ...(srcSet ? { imageSrcSet: srcSet, imageSizes: sizes } : {}),
    })
  }
}
