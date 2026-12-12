import type { StaticImageData } from 'next/image'

import hero from './resources-hero.jpg'

export type ResourcesBuiltInPhoto = {
  image: StaticImageData
  /** Empty means decorative. */
  alt: string
  /** CSS object-position, used when the photo is cropped to fit. */
  position: string
}

/** Built-in photos, used until an editor chooses their own. Credits are in credits.ts. */
export const RESOURCES_PHOTOS: { hero: ResourcesBuiltInPhoto } = {
  hero: { image: hero, alt: '', position: '50% 40%' },
}
