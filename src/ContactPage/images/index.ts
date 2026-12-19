import type { BuiltInPhoto } from '@/utilities/mediaPhoto'

// The built-in photo is About's chapel picture, used here without a copy. Its credit is in
// src/AboutPage/images/credits.ts.
import chapel from '@/AboutPage/images/sunday-evening.jpg'

/** Built-in photos, used until an editor chooses their own */
export const CONTACT_PHOTOS: { hero: BuiltInPhoto } = {
  hero: { image: chapel, alt: '', position: '50% 55%' },
}
