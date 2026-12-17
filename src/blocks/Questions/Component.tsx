import React from 'react'

import { Accordion } from '@/components/Accordion'
import { LABELED_COLUMN } from '@/components/LabeledBand'
import { Section } from '@/components/Section'
import type { QuestionsBlock as QuestionsFields } from '@/payload-types'
import { paragraphsOf } from '@/utilities/mediaPhoto'

/** Questions that each open to show their answer, on light gray, as What we believe on About */
export const QuestionsBlock: React.FC<{ block: QuestionsFields; id: string }> = ({ block, id }) => {
  const heading = block.heading?.trim()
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
            <Accordion key={item.id ?? index} title={item.title}>
              {paragraphsOf(item.text).map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
            </Accordion>
          ))}
        </div>
      </div>
    </Section>
  )
}
