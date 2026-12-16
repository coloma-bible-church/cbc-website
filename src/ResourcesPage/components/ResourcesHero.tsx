import React from 'react'

import { Hero } from '@/components/Hero'

import type { ResourcesContent } from '../types'

/** The big photo at the top, with the heading alone in the middle: no buttons, no sentence */
export const ResourcesHero: React.FC<{ hero: ResourcesContent['hero'] }> = ({ hero }) => (
  <Hero align="center" heading={hero.heading} photo={hero.photo} short />
)
