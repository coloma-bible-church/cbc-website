import React from 'react'

import { Paragraphs } from '@/components/Paragraphs'
import { Section } from '@/components/Section'

/** The church's mission in the navy band under the photo, a paragraph for each blank-line break */
export const MissionBand: React.FC<{ mission: string }> = ({ mission }) => (
  <Section as="div" band="navy" className="py-8 lg:py-16" spaced={false}>
    <Paragraphs
      className="mx-auto max-w-[73.375rem] text-center text-lead font-semibold"
      text={mission}
    />
  </Section>
)
