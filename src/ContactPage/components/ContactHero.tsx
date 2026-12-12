import React from 'react'

import { Hero } from '@/components/Hero'

import type { ContactContent } from '../types'

/** The big photo at the top, with the heading alone in the middle */
export const ContactHero: React.FC<{ hero: ContactContent['hero'] }> = ({ hero }) => (
  <Hero
    align="center"
    // A phone gets a short hero, as a heading alone doesn't need Home's height
    className="min-h-[17.5rem] pb-header lg:min-h-hero"
    compact
    heading={hero.heading}
    image={hero.photo.media ? undefined : hero.photo.image}
    imageAlt=""
    imagePosition={hero.photo.position}
    imageQuality={75}
    media={hero.photo.media}
    overlay="multiply"
  />
)
