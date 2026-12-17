import type { StaticImageData } from 'next/image'

import hero from './sermons-hero.jpg'

export type SermonsBuiltInPhoto = {
  image: StaticImageData
  /** Empty means decorative. */
  alt: string
  /** CSS object-position, used when the photo is cropped to fit. */
  position: string
}

/** Built-in photos, used until an editor chooses their own. Credits are in credits.ts. */
export const SERMONS_PHOTOS: { hero: SermonsBuiltInPhoto } = {
  hero: { image: hero, alt: '', position: '50% 50%' },
}
