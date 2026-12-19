import type { Block } from 'payload'

import { rowLabel } from '@/components/RowLabel/config'

/**
 * Titles that each open to show their text when clicked, like What we believe on the About page:
 * questions and answers, or any list of short sections
 */
export const Questions: Block = {
  slug: 'questions',
  interfaceName: 'QuestionsBlock',
  labels: { singular: 'Questions and answers', plural: 'Questions and answers' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      label: 'Heading',
      maxLength: 80,
      admin: { description: 'Optional.' },
    },
    {
      name: 'items',
      type: 'array',
      label: 'Questions',
      labels: { singular: 'Question', plural: 'Questions' },
      required: true,
      minRows: 1,
      maxRows: 20,
      admin: {
        description:
          'Each opens to show its answer when someone clicks it. Drag a question to move it.',
        components: { RowLabel: rowLabel({ from: 'title', noun: 'Question' }) },
      },
      fields: [
        {
          name: 'title',
          type: 'text',
          label: 'Question',
          required: true,
          maxLength: 120,
        },
        {
          name: 'text',
          type: 'textarea',
          label: 'Answer',
          required: true,
          maxLength: 8000,
          admin: { description: 'A blank line starts a new paragraph.' },
        },
      ],
    },
  ],
}
