import React from 'react'

import { PhotoImage } from '@/HomePage/components/PhotoImage'
import { Section } from '@/components/Section'
import { bigWordStyle, LABELED_COLUMN } from '@/components/LabeledBand'
import { cn } from '@/utilities/ui'

import type { AboutContent } from '../types'

/**
 * One service: its photo, then its name, day and time, and what to say about it. One line is a
 * paragraph; two or three are a list. A service without a day and time (its Site settings service
 * was deleted, or a page's own photo row with no detail) leaves that line out, and a page's own
 * photo row may have no photo until an editor chooses another (it was taken out of Media). Its
 * name is a heading under the big word, or, with no big word, a heading of its own.
 */
const ServiceRow: React.FC<{
  service: AboutContent['services'][number]
  Heading: 'h2' | 'h3'
}> = ({ service, Heading }) => (
  <li className="grid gap-6 lg:grid-cols-[32.8125rem_minmax(0,1fr)] lg:items-center lg:gap-[6.125rem]">
    <div className="relative aspect-[2/1] w-full max-w-[32.8125rem] overflow-hidden">
      {(service.photo.media || service.photo.image) && (
        <PhotoImage photo={service.photo} quality={75} sizes="(min-width: 48rem) 525px, 100vw" />
      )}
    </div>
    <div>
      <Heading className="font-sans text-lead leading-normal font-semibold text-band-heading">
        {service.name}
      </Heading>
      {service.when && (
        <p className="text-lead leading-normal font-semibold text-band-heading">{service.when}</p>
      )}
      {service.lines.length === 1 && (
        <p className="mt-4 text-body-sm leading-[1.5] font-medium lg:text-body">
          {service.lines[0]}
        </p>
      )}
      {service.lines.length > 1 && (
        <ul className="mt-4 list-disc space-y-[1.1875rem] pl-5 text-body-sm leading-[1.5] font-medium lg:text-body">
          {service.lines.map((line, index) => (
            <li key={`${line}-${index}`}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  </li>
)

/**
 * SERVICES: a row for each regular service, with its photo. /about#services comes here. A page in
 * Pages uses it for its own rows, with its own big word (or none) and id.
 */
export const ServiceRows: React.FC<{
  services: AboutContent['services']
  /** The big thin word above the rows; none leaves it out */
  heading?: string | null
  /** The section's id, an anchor; the heading's is `${id}-heading` */
  id?: string
}> = ({ services, heading = 'Services', id = 'services' }) => (
  <Section
    aria-labelledby={heading ? `${id}-heading` : undefined}
    band="off-white"
    className="scroll-mt-20"
    contained={false}
    id={id}
  >
    <div className={LABELED_COLUMN}>
      {heading && (
        <h2
          // Up by the room above the capitals, so they start a section's space below the band's top
          className="-mt-[0.15em] mb-14 text-display font-heading text-band-heading uppercase lg:mb-24"
          id={`${id}-heading`}
          style={bigWordStyle(heading)}
        >
          {heading}
        </h2>
      )}
      <ul className={cn('grid gap-16 lg:gap-20')}>
        {services.map((service, index) => (
          <ServiceRow
            Heading={heading ? 'h3' : 'h2'}
            key={`${service.name}-${index}`}
            service={service}
          />
        ))}
      </ul>
    </div>
  </Section>
)
