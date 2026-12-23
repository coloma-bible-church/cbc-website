import React from 'react'

import { ServiceChangeNote } from '@/components/Events/ServiceChangeNote'
import { bigWordStyle, LABELED_COLUMN } from '@/components/LabeledBand'
import { PhotoImage } from '@/components/PhotoImage'
import { Section } from '@/components/Section'
import type { ServiceChange } from '@/events/arrange'
import type { Photo } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

/**
 * One row: a photo beside a name, the line under it (a service's day and time, "Sunday, 9:45 am",
 * or a page's own detail; empty for none) and what to say about it
 */
export type PhotoRow = {
  name: string
  when: string
  /** What's different about a service's next date: said under its day and time */
  changes?: ServiceChange[]
  lines: string[]
  photo: Photo
}

/**
 * One row: its photo, then its name, day and time, and what to say about it. One line is a
 * paragraph; two or three are a list. A service without a day and time (its Site settings service
 * was deleted, or a page's own photo row with no detail) leaves that line out, and a page's own
 * photo row may have no photo until an editor chooses another (it was taken out of Media). Its
 * name is a heading under the big word, or, with no big word, a heading of its own.
 */
const Row: React.FC<{ row: PhotoRow; Heading: 'h2' | 'h3' }> = ({ row, Heading }) => (
  <li className="grid gap-6 lg:grid-cols-[32.8125rem_minmax(0,1fr)] lg:items-center lg:gap-[6.125rem]">
    <div className="relative aspect-[2/1] w-full max-w-[32.8125rem] overflow-hidden">
      {(row.photo.media || row.photo.image) && (
        // On a phone, less the column's 100px of side padding (LABELED_COLUMN)
        <PhotoImage
          photo={row.photo}
          quality={75}
          sizes="(min-width: 48rem) 525px, calc(100vw - 100px)"
        />
      )}
    </div>
    <div>
      <Heading className="font-sans text-lead leading-normal font-semibold text-band-heading">
        {row.name}
      </Heading>
      {row.when && (
        <p className="text-lead leading-normal font-semibold text-band-heading">{row.when}</p>
      )}
      {row.changes?.map((change) => (
        <ServiceChangeNote change={change} className="text-accent-hover" key={change.day} />
      ))}
      {row.lines.length === 1 && (
        <p className="mt-4 text-body-sm leading-[1.5] font-medium lg:text-body">{row.lines[0]}</p>
      )}
      {row.lines.length > 1 && (
        <ul className="mt-4 list-disc space-y-[1.1875rem] pl-5 text-body-sm leading-[1.5] font-medium lg:text-body">
          {row.lines.map((line, index) => (
            <li key={`${line}-${index}`}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  </li>
)

/**
 * Rows of a photo beside a heading and a few lines, under a big thin word: the About page's
 * SERVICES (/about#services comes here), and a page in Pages' photo rows, with its own big word
 * (or none) and id.
 */
export const PhotoRows: React.FC<{
  rows: PhotoRow[]
  /** The big thin word above the rows; null leaves it out */
  heading: string | null
  /** The section's id, an anchor; the heading's is `${id}-heading` */
  id: string
}> = ({ rows, heading, id }) => (
  <Section
    aria-labelledby={heading ? `${id}-heading` : undefined}
    band="off-white"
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
        {rows.map((row, index) => (
          <Row Heading={heading ? 'h3' : 'h2'} key={`${row.name}-${index}`} row={row} />
        ))}
      </ul>
    </div>
  </Section>
)
