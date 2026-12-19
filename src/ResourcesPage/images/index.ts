import type { BuiltInPhoto } from '@/utilities/mediaPhoto'

import hero from './resources-hero.jpg'

/** Built-in photos, used until an editor chooses their own. Credits are in credits.ts. */
export const RESOURCES_PHOTOS: { hero: BuiltInPhoto } = {
  hero: { image: hero, alt: '', position: '50% 40%' },
}
