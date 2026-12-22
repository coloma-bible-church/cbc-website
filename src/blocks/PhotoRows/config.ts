import type { Block } from 'payload'

import { rowLabel } from '@/components/RowLabel/config'
import { photo } from '@/fields/photo'

/** Rows of a photo beside a heading and a few lines, like the services on the About page */
export const PhotoRows: Block = {
  slug: 'photoRows',
  interfaceName: 'PhotoRowsBlock',
  labels: { singular: 'Photo rows', plural: 'Photo rows' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      label: 'Big word',
      maxLength: 20,
      admin: {
        description:
          'Optional. A word or two in large thin capitals above the rows, like SERVICES on the ' +
          'About page.',
      },
    },
    {
      name: 'rows',
      type: 'array',
      label: 'Rows',
      labels: { singular: 'Row', plural: 'Rows' },
      // At least one: required, as minRows alone lets an empty list through
      required: true,
      minRows: 1,
      maxRows: 10,
      admin: {
        description: 'People see them in this order. Drag a row to move it.',
        components: { RowLabel: rowLabel({ from: 'heading', noun: 'Row' }) },
      },
      fields: [
        {
          name: 'heading',
          type: 'text',
          label: 'Heading',
          required: true,
          maxLength: 80,
        },
        {
          name: 'detail',
          type: 'text',
          label: 'Second line',
          maxLength: 80,
          admin: {
            description:
              'Optional. A short line under the heading, like a role. For a regular service, ' +
              'leave the time out, and add an Invitation section with a button to ' +
              '/about#services, where the times follow the church’s Google Calendar.',
          },
        },
        {
          name: 'lines',
          type: 'array',
          label: 'What to say about it',
          labels: { singular: 'Line', plural: 'Lines' },
          maxRows: 3,
          admin: {
            description:
              'Optional. One short sentence is shown as a paragraph. Two or three are shown as ' +
              'a list. Fewer is better.',
            components: { RowLabel: rowLabel({ from: 'text', noun: 'Line' }) },
          },
          fields: [
            {
              name: 'text',
              type: 'text',
              label: 'Line',
              required: true,
              maxLength: 140,
            },
          ],
        },
        photo({
          name: 'photo',
          label: 'Photo',
          required: true,
          cropped: true,
          description: 'About 2 wide by 1 tall looks best.',
        }),
      ],
    },
  ],
}
