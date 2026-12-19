import React from 'react'

import { ButtonLink } from '@/components/ButtonLink'
import { Hero } from '@/components/Hero'

import type { HomeContent } from '../types'
import { ServiceTimes } from './ServiceTimes'

/** The big photo at the top: the heading, up to two buttons, and the service times */
export const HomeHero: React.FC<{
  hero: HomeContent['hero']
  serviceTimes: HomeContent['serviceTimes']
}> = ({ hero, serviceTimes }) => (
  <Hero
    actions={
      hero.buttons.length > 0 ? (
        <>
          {hero.buttons.map((link, index) => (
            <ButtonLink
              // The frame's two buttons are the same 135px wide; a longer label widens its own
              className="max-sm:min-h-7 max-sm:px-4 md:min-w-[8.4375rem]"
              key={`${link.href}-${index}`}
              link={link}
            />
          ))}
        </>
      ) : undefined
    }
    align="center"
    aside={serviceTimes.length > 0 ? <ServiceTimes times={serviceTimes} /> : undefined}
    asidePlacement="corner"
    // With the service times in the corner, the heading and buttons sit a little above the middle,
    // as designed: the buttons' top at 386px of 656
    className="xl:pb-12"
    heading={hero.heading}
    photo={hero.photo}
  />
)
