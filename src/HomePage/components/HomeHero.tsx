import React from 'react'

import { Hero } from '@/components/Hero'

import type { HomeContent } from '../types'
import { ButtonLink } from './ButtonLink'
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
              className="max-sm:min-h-7 max-sm:px-4"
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
    heading={hero.heading}
    image={hero.photo.media ? undefined : hero.photo.image}
    imageAlt=""
    imagePosition={hero.photo.position}
    imageQuality={75}
    media={hero.photo.media}
    overlay="multiply"
  />
)
