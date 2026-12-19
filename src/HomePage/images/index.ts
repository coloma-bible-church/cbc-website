import type { BuiltInPhoto } from '@/utilities/mediaPhoto'

import coffee from './community-coffee.jpg'
import bibleStudy from './community-bible-study.jpg'
import meal from './community-meal.jpg'
import pews from './community-pews.jpg'
import hero from './hero.jpg'
import whatToExpect from './what-to-expect.jpg'

/** Built-in photos, used until an editor chooses their own. Credits are in credits.ts. */
export const HOME_PHOTOS: {
  hero: BuiltInPhoto
  whatToExpect: BuiltInPhoto
  community: [BuiltInPhoto, BuiltInPhoto, BuiltInPhoto, BuiltInPhoto]
} = {
  hero: { image: hero, alt: '', position: '50% 55%' },
  whatToExpect: {
    image: whatToExpect,
    alt: 'A worshipper holding an open hymnal during a service',
    position: '45% 50%',
  },
  community: [
    {
      image: coffee,
      alt: 'Three friends sharing coffee and pie in a living room',
      position: '50% 40%',
    },
    {
      image: bibleStudy,
      alt: 'A small group talking together, with Bibles open on the floor and in their laps',
      position: '40% 50%',
    },
    {
      image: meal,
      alt: 'Friends passing a dish across a table at a shared meal',
      position: '50% 50%',
    },
    {
      image: pews,
      alt: 'Hymnals resting in the rack of a wooden church pew',
      position: '65% 50%',
    },
  ],
}
