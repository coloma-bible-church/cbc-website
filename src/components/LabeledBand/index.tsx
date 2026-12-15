import React from 'react'

import { Section, type Band } from '@/components/Section'
import { cn } from '@/utilities/ui'

/** The page's inner column on the About page: 1130px wide at desktop, 52px in on a phone */
export const LABELED_COLUMN = 'mx-auto w-full max-w-[74.625rem] pr-12 pl-[3.25rem] md:px-8'

/**
 * A big thin word's size: the design's, unless a word of more than 8 letters wouldn't fit across
 * a phone's column (the screen less 100px), when it shrinks to fit. Up to 8 letters, as SERVICES,
 * fit at the design's size.
 */
export function bigWordStyle(text: string): React.CSSProperties | undefined {
  const longest = Math.max(...text.split(/\s+/).map((word) => word.length))
  if (longest <= 8) return undefined
  // Each capital in Poppins Thin is at most about 0.65em wide, in an ordinary word
  const ems = (longest * 0.65).toFixed(2)
  return { fontSize: `min(var(--text-display), calc((100vw - 6.25rem) / ${ems}))` }
}

type LabeledBandProps = {
  /** The big thin word: WHY. Written in sentence case; CSS makes it capitals. */
  label: string
  /** The rest of the accessible name, said after the label: "we exist" */
  srLabel?: string
  band: Band
  /** The section's id, an anchor like /about#beliefs; the heading's is `${id}-heading` */
  id: string
  /** Lines the label up with the top of the text, not the middle */
  align?: 'center' | 'start'
  className?: string
  children?: React.ReactNode
}

/**
 * A band with a big thin word at the left and the words it stands for beside it (under it on a
 * phone): WHY, WHO and WHAT on the About page. The word is the band's h2.
 */
export const LabeledBand: React.FC<LabeledBandProps> = ({
  label,
  srLabel,
  band,
  id,
  align = 'center',
  className,
  children,
}) => (
  <Section
    aria-labelledby={`${id}-heading`}
    band={band}
    className={cn('scroll-mt-20 py-12 lg:py-[3.125rem]', className)}
    contained={false}
    id={id}
    spaced={false}
  >
    <div
      className={cn(
        LABELED_COLUMN,
        // The word's column is 20rem, or wider for a word that needs it (a page's own band)
        'grid gap-3 lg:grid-cols-[minmax(20rem,max-content)_minmax(0,1fr)] lg:gap-0',
        align === 'center' ? 'lg:items-center' : 'lg:items-start',
      )}
    >
      <h2
        className="text-display font-heading text-band-heading uppercase lg:pr-8"
        id={`${id}-heading`}
        style={bigWordStyle(label)}
      >
        {label}
        {srLabel && (
          <>
            {/* The space is its own text, so the name reads "Why we exist" everywhere */}{' '}
            <span className="sr-only">{srLabel.trim()}</span>
          </>
        )}
      </h2>
      <div>{children}</div>
    </div>
  </Section>
)
