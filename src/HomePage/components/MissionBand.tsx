import React from 'react'

import { Section } from '@/components/Section'
import { paragraphsOf } from '@/utilities/mediaPhoto'

/** The church's mission in the navy band under the photo, a paragraph for each blank-line break */
export const MissionBand: React.FC<{ mission: string }> = ({ mission }) => (
  <Section as="div" band="navy" className="py-8 lg:py-16" spaced={false}>
    <div className="mx-auto max-w-[73.375rem] space-y-4 text-center text-lead font-semibold">
      {paragraphsOf(mission).map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  </Section>
)
