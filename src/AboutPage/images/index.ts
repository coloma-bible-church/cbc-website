import type { BuiltInPhoto } from '@/utilities/mediaPhoto'

import hero from './hero.jpg'
import sundayEvening from './sunday-evening.jpg'
import sundayMorning from './sunday-morning.jpg'
import sundaySchool from './sunday-school.jpg'
import wednesday from './wednesday.jpg'

/**
 * Built-in photos, used until an editor chooses their own. The four service photos are in the
 * order of the default services. Credits are in credits.ts.
 */
export const ABOUT_PHOTOS: {
  hero: BuiltInPhoto
  services: [BuiltInPhoto, BuiltInPhoto, BuiltInPhoto, BuiltInPhoto]
} = {
  hero: { image: hero, alt: '', position: '35% 48%' },
  services: [
    {
      image: sundaySchool,
      alt: 'Women studying the Bible together around a table',
      position: '50% 50%',
    },
    {
      image: sundayMorning,
      alt: 'A congregation standing together during a service',
      position: '50% 50%',
    },
    {
      image: sundayEvening,
      alt: 'A quiet chapel with wooden beams and string lights',
      position: '50% 50%',
    },
    {
      image: wednesday,
      alt: 'Hands folded in prayer over an open Bible',
      position: '50% 50%',
    },
  ],
}
