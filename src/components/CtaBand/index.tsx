import React from 'react'

import { Section } from '@/components/Section'

/** A navy band with a centered heading and, under it, one button (or none) */
export const CtaBand: React.FC<{
  heading: string
  id?: string
  children?: React.ReactNode
}> = ({ heading, id = 'cta-heading', children }) => (
  <Section aria-labelledby={id} band="navy" className="py-12" spaced={false}>
    <h2
      className="text-center text-h1 font-heading font-semibold text-balance text-band-heading"
      id={id}
    >
      {heading}
    </h2>
    {children && <div className="mt-5 flex justify-center">{children}</div>}
  </Section>
)
