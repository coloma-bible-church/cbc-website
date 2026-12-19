import React from 'react'

import { Accordion } from '@/components/Accordion'
import { LABELED_COLUMN } from '@/components/LabeledBand'
import { Paragraphs } from '@/components/Paragraphs'
import { Section } from '@/components/Section'
import type { QuestionsBlock as QuestionsFields } from '@/payload-types'
import { curlyQuotes } from '@/utilities/typography'

/** Questions that each open to show their answer, on light gray, as What we believe on About */
export const QuestionsBlock: React.FC<{ block: QuestionsFields; id: string }> = ({ block, id }) => {
  const heading = curlyQuotes(block.heading?.trim() ?? '')
  return (
    <Section
      aria-labelledby={heading ? `${id}-heading` : undefined}
      band="light-gray"
      contained={false}
      id={id}
    >
      <div className={LABELED_COLUMN}>
        {heading && (
          <h2
            className="mb-8 text-h1 font-heading font-semibold text-balance text-band-heading"
            id={`${id}-heading`}
          >
            {heading}
          </h2>
        )}
        <div className="space-y-[0.6875rem] lg:space-y-[1.1875rem]">
          {(block.items ?? []).map((item, index) => (
            <Accordion key={item.id ?? index} title={curlyQuotes(item.title)}>
              {/* The Accordion's line height for its paragraphs, which here are a level down */}
              <Paragraphs className="leading-[1.6]" text={item.text} />
            </Accordion>
          ))}
        </div>
      </div>
    </Section>
  )
}
