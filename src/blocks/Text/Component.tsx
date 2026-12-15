import React from 'react'

import { LABELED_COLUMN } from '@/components/LabeledBand'
import RichText from '@/components/RichText'
import { Section } from '@/components/Section'
import type { TextBlock as TextFields } from '@/payload-types'

/**
 * Paragraphs, headings and lists on the off-white page, in the site's type: its body size, its
 * headings, and links and bold in the text's own navy
 */
export const TextBlock: React.FC<{ block: TextFields }> = ({ block }) => (
  <Section band="off-white" contained={false}>
    <div className={LABELED_COLUMN}>
      <RichText
        className="mx-0 max-w-[42.25rem] text-body prose-headings:font-semibold prose-h2:text-h2 prose-h3:text-h3 [--tw-prose-bold:currentColor] [--tw-prose-bullets:currentColor] [--tw-prose-counters:currentColor] [--tw-prose-links:currentColor]"
        data={block.text}
        enableGutter={false}
      />
    </div>
  </Section>
)
