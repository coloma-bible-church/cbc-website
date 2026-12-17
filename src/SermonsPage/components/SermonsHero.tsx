import React from 'react'

import { Hero } from '@/components/Hero'

import type { SermonsContent } from '../types'

/**
 * Read before the heading by screen readers only, so the page's h1 names the page ("Sermons:
 * Listen Now") whatever an editor calls it, while it looks just as designed
 */
export const SERMONS_HEADING_HIDDEN = 'Sermons: '

/** The big photo at the top, with the heading alone in the middle: no buttons, no sentence */
export const SermonsHero: React.FC<{ hero: SermonsContent['hero'] }> = ({ hero }) => (
  <Hero
    align="center"
    heading={
      <>
        <span className="sr-only">{SERMONS_HEADING_HIDDEN}</span>
        {hero.heading}
      </>
    }
    photo={hero.photo}
    short
  />
)
