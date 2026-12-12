import React from 'react'

import { Hero } from '@/components/Hero'

import type { ResourcesContent } from '../types'

/** The big photo at the top, with the heading alone in the middle: no buttons, no sentence */
export const ResourcesHero: React.FC<{ hero: ResourcesContent['hero'] }> = ({ hero }) => (
  <Hero
    align="center"
    // The heading sits in the middle of the whole frame. A phone gets a short hero, as a heading
    // alone doesn't need Home's height (compact has none of its own; this sets it)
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
