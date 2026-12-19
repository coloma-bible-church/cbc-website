import type { Block } from 'payload'

import { photo } from '@/fields/photo'

/** The top of a page: its heading in white on navy, or on a photo darkened with navy */
export const PageHeading: Block = {
  slug: 'pageHeading',
  interfaceName: 'PageHeadingBlock',
  labels: { singular: 'Page heading', plural: 'Page headings' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      label: 'Heading',
      maxLength: 60,
      admin: {
        description: 'Optional. A few words in large type. Leave empty to use the page’s title.',
      },
    },
    {
      name: 'intro',
      type: 'textarea',
      label: 'Introduction',
      maxLength: 300,
      admin: { description: 'Optional. A sentence or two under the heading.' },
    },
    photo({
      name: 'photo',
      label: 'Photo',
      description:
        'Optional. A wide photo behind the heading, at least 2000 pixels across. It’s darkened ' +
        'with navy so the words stand out. Leave empty for plain navy.',
    }),
    {
      name: 'size',
      type: 'radio',
      label: 'Height',
      required: true,
      defaultValue: 'short',
      options: [
        { label: 'Short', value: 'short' },
        { label: 'Tall, like the top of the About page', value: 'tall' },
      ],
      admin: { layout: 'horizontal', description: 'Tall suits a photo.' },
    },
  ],
}
