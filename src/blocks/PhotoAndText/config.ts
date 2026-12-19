import type { Block } from 'payload'

import { rowLabel } from '@/components/RowLabel/config'
import { photo } from '@/fields/photo'
import { siteLinkFields } from '@/fields/siteLink'

/** A photo beside a heading, some words and a button, like What to expect on the home page */
export const PhotoAndText: Block = {
  slug: 'photoAndText',
  interfaceName: 'PhotoAndTextBlock',
  labels: { singular: 'Photo and text', plural: 'Photos and text' },
  fields: [
    photo({
      name: 'photo',
      label: 'Photo',
      required: true,
      description:
        'Beside the words on a computer, and above them, cropped wide, on a phone. In Media, set ' +
        'the photo’s focal point so the important part stays in view.',
    }),
    {
      name: 'photoSide',
      type: 'radio',
      label: 'Photo on the',
      required: true,
      defaultValue: 'left',
      options: [
        { label: 'Left', value: 'left' },
        { label: 'Right', value: 'right' },
      ],
      admin: {
        layout: 'horizontal',
        description: 'On a computer. Two in a row look best on opposite sides.',
      },
    },
    {
      name: 'heading',
      type: 'text',
      label: 'Heading',
      required: true,
      maxLength: 60,
    },
    {
      name: 'text',
      type: 'textarea',
      label: 'Text',
      required: true,
      maxLength: 1000,
      admin: { description: 'A blank line starts a new paragraph.' },
    },
    {
      name: 'buttons',
      type: 'array',
      label: 'Button',
      labels: { singular: 'Button', plural: 'Buttons' },
      maxRows: 1,
      admin: {
        description: 'Optional. One button under the words.',
        components: { RowLabel: rowLabel({ from: 'label', noun: 'Button', numbered: true }) },
      },
      fields: siteLinkFields(),
    },
  ],
}
