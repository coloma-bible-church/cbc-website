import type { StaticImageData } from 'next/image'

// The built-in photo is About's chapel picture, used here without a copy. Its credit is in
// src/AboutPage/images/credits.ts.
import chapel from '@/AboutPage/images/sunday-evening.jpg'

export type ContactPhoto = {
  image: StaticImageData
  /** Empty means decorative. */
  alt: string
  /** CSS object-position, used when the photo is cropped to fit. */
  position: string
}

/** Built-in photos, used until an editor chooses their own */
export const CONTACT_PHOTOS: { hero: ContactPhoto } = {
  hero: { image: chapel, alt: '', position: '50% 55%' },
}
