import React from 'react'

import { LABELED_COLUMN, LabeledBand } from '@/components/LabeledBand'
import { Section } from '@/components/Section'
import type { BandBlock as BandFields } from '@/payload-types'
import { paragraphsOf } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

// The words as the About page's WHY and WHO bands have them. On orange they're bold, so white on
// orange counts as large text (3.6:1 passes at 3:1).
const TEXT_CLASS: Record<BandFields['color'], string> = {
  navy: 'text-body leading-[1.35] font-medium',
  accent: 'text-[1.1875rem] leading-[1.35] font-bold lg:text-xl',
  'off-white': 'text-body',
}

/**
 * A band of color with a heading and paragraphs. With a big word, it's the About page's WHY band:
 * the word at the left, the words beside it.
 */
export const BandBlock: React.FC<{ block: BandFields; id: string }> = ({ block, id }) => {
  const label = block.label?.trim()
  const heading = block.heading?.trim()
  const words = (
    <div className={cn('max-w-[42.25rem] space-y-4', TEXT_CLASS[block.color])}>
      {paragraphsOf(block.text).map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  )

  if (label) {
    return (
      <LabeledBand band={block.color} id={id} label={label}>
        {heading && (
          <h3 className="mb-3 text-h3 font-heading font-semibold text-band-heading">{heading}</h3>
        )}
        {words}
      </LabeledBand>
    )
  }
  return (
    <Section
      aria-labelledby={heading ? `${id}-heading` : undefined}
      band={block.color}
      className="py-12 lg:py-[3.125rem]"
      contained={false}
      id={id}
      spaced={false}
    >
      <div className={LABELED_COLUMN}>
        {heading && (
          <h2
            className="mb-4 text-h1 font-heading font-semibold text-balance text-band-heading"
            id={`${id}-heading`}
          >
            {heading}
          </h2>
        )}
        {words}
      </div>
    </Section>
  )
}
