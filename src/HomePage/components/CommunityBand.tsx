import React from 'react'

import { Section } from '@/components/Section'

import type { HomeContent } from '../types'
import { PhotoStrip } from './PhotoStrip'

/** The navy "Our Community" band, with the row of photos under it */
export const CommunityBand: React.FC<{ content: HomeContent['community'] }> = ({ content }) => (
  <>
    <Section
      aria-labelledby="our-community"
      band="navy"
      className="py-10 text-center lg:pt-[3.375rem] lg:pb-12"
      spaced={false}
    >
      <h2 className="text-h1 font-heading font-semibold text-band-heading" id="our-community">
        {content.heading}
      </h2>
      <p className="mt-2 text-body">{content.text}</p>
    </Section>
    <PhotoStrip photos={content.photos} />
  </>
)
