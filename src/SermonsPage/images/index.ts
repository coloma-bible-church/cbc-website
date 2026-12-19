import type { BuiltInPhoto } from '@/utilities/mediaPhoto'

import hero from './sermons-hero.jpg'

/** Built-in photos, used until an editor chooses their own. Credits are in credits.ts. */
export const SERMONS_PHOTOS: { hero: BuiltInPhoto } = {
  hero: { image: hero, alt: '', position: '50% 50%' },
}
