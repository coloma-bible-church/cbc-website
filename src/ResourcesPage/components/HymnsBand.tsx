import React from 'react'

import { Section } from '@/components/Section'
import { EMPTY } from '@/utilities/emptyStates'

import type { ResourcesContent } from '../types'
import { HymnCard } from './HymnCard'

/**
 * The new hymns band: a heading and up to three cards, centered however many there are. Cards are
 * a third of the row wide from tablets up, so one or two sit in the middle with no empty cells.
 */
export const HymnsBand: React.FC<{ content: ResourcesContent['hymns'] }> = ({ content }) => (
  <Section
    aria-labelledby="resources-hymns"
    band="navy"
    className="py-12 lg:pt-14 lg:pb-20"
    spaced={false}
  >
    <h2
      className="text-h2 text-center font-heading font-semibold text-band-heading"
      id="resources-hymns"
    >
      {content.heading}
    </h2>
    {content.hymns.length > 0 ? (
      <div className="mx-auto mt-8 flex max-w-[76.375rem] flex-wrap items-start justify-center gap-8 md:gap-6 lg:mt-12 lg:gap-12">
        {content.hymns.map((hymn, index) => (
          <HymnCard
            className="mx-auto w-full max-w-[30rem] md:mx-0 md:w-[calc((100%-3rem)/3)] md:max-w-none lg:w-[calc((100%-6rem)/3)]"
            hymn={hymn}
            key={`${hymn.title}-${index}`}
          />
        ))}
      </div>
    ) : (
      <p className="mt-8 text-center text-body text-balance lg:mt-12">{EMPTY.hymns}</p>
    )}
  </Section>
)
