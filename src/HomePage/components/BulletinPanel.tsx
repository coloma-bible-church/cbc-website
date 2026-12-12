import React from 'react'

import { BulletinIcon } from '@/components/BulletinIcon'
import { Section } from '@/components/Section'

import type { HomeContent } from '../types'
import { PANEL_CLASS } from './panel'

/** The newest bulletin: its Sunday and a PDF icon, both one link to the PDF */
export const BulletinPanel: React.FC<{ content: HomeContent['panels']['bulletin'] }> = ({
  content,
}) => {
  const { bulletin, heading } = content
  return (
    <Section aria-labelledby="panel-bulletin" band="navy" className={PANEL_CLASS} spaced={false}>
      <h2 className="text-h3 font-heading font-semibold text-band-heading" id="panel-bulletin">
        {heading}
      </h2>
      {bulletin ? (
        <a className="group mt-3 inline-flex flex-col items-center gap-3" href={bulletin.href}>
          <span className="text-[0.9375rem] group-hover:underline">{bulletin.title}</span>
          <BulletinIcon /> <span className="sr-only">bulletin (PDF)</span>
        </a>
      ) : (
        <p className="mt-3">The newest bulletin will be here after Sunday morning.</p>
      )}
    </Section>
  )
}
