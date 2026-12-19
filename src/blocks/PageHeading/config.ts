import type { Block } from 'payload'

import { photo } from '@/fields/photo'
import { HERO_PHOTO_SIZE, withWidePhotoWarning } from '@/fields/warnings'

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
    // Warns when the photo chosen doesn't suit the wide band, as the fixed pages' top photo does
    withWidePhotoWarning(
      photo({
        name: 'photo',
        label: 'Photo',
        cropped: true,
        description:
          `Optional. A wide photo behind the heading, ${HERO_PHOTO_SIZE}. It’s darkened with ` +
          'navy so the words stand out. Leave empty for plain navy.',
      }),
      'heading',
    ),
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
