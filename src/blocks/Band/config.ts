import type { Block } from 'payload'

/** The bands an editor can choose, as Section names them */
export const BAND_COLORS = [
  { label: 'Navy', value: 'navy' },
  { label: 'Orange', value: 'accent' },
  { label: 'Off-white', value: 'off-white' },
] as const

/**
 * A band of color with words on it, and, if wanted, a big thin word at the left, like the WHY and
 * WHO bands on the About page
 */
export const Band: Block = {
  slug: 'band',
  interfaceName: 'BandBlock',
  labels: { singular: 'Band', plural: 'Bands' },
  fields: [
    {
      name: 'color',
      type: 'radio',
      label: 'Color',
      required: true,
      defaultValue: 'navy',
      options: [...BAND_COLORS],
      admin: {
        layout: 'horizontal',
        description: 'On orange the words are bold, so they stay easy to read: keep them short.',
      },
    },
    {
      name: 'label',
      type: 'text',
      label: 'Big word',
      // A longer word shrinks to fit a phone (bigWordStyle)
      maxLength: 12,
      admin: {
        description:
          'Optional. One short word in large thin capitals at the left, like WHY or WHO on the ' +
          'About page.',
      },
    },
    {
      name: 'heading',
      type: 'text',
      label: 'Heading',
      maxLength: 80,
      admin: { description: 'Optional.' },
    },
    {
      name: 'text',
      type: 'textarea',
      label: 'Text',
      required: true,
      maxLength: 2000,
      admin: { description: 'A blank line starts a new paragraph.' },
    },
  ],
}
