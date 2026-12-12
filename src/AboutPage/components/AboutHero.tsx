import React from 'react'

import { Hero } from '@/components/Hero'

import type { AboutContent } from '../types'
import { ConstitutionButton } from './ConstitutionButton'

/** The big photo at the top: the heading and a button to the constitution */
export const AboutHero: React.FC<{
  hero: AboutContent['hero']
  constitution: AboutContent['constitution']
}> = ({ hero, constitution }) => (
  <Hero
    actions={
      constitution ? (
        <ConstitutionButton className="max-sm:min-h-7 max-sm:px-4" constitution={constitution} />
      ) : undefined
    }
    align="center"
    heading={hero.heading}
    image={hero.photo.media ? undefined : hero.photo.image}
    imageAlt=""
    imagePosition={hero.photo.position}
    imageQuality={75}
    media={hero.photo.media}
    overlay="multiply"
  />
)
