import React from 'react'

import { Hero } from '@/components/Hero'

import type { ContactContent } from '../types'

/** The big photo at the top, with the heading alone in the middle */
export const ContactHero: React.FC<{ hero: ContactContent['hero'] }> = ({ hero }) => (
  <Hero align="center" heading={hero.heading} photo={hero.photo} short />
)
