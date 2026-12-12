import React from 'react'

import { Section } from '@/components/Section'

/** The church's mission in the navy band under the photo */
export const MissionBand: React.FC<{ mission: string }> = ({ mission }) => (
  <Section as="div" band="navy" className="py-8 lg:py-16" spaced={false}>
    <p className="mx-auto max-w-[73.375rem] text-center text-lead font-semibold">{mission}</p>
  </Section>
)
