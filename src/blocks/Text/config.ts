import type { Block } from 'payload'
import {
  FixedToolbarFeature,
  HeadingFeature,
  lexicalEditor,
  OrderedListFeature,
  UnorderedListFeature,
} from '@payloadcms/richtext-lexical'

import { linkFeature, validateLinks } from '@/fields/defaultLexical'

/** Paragraphs on the off-white page, with headings, lists and links where needed */
export const Text: Block = {
  slug: 'text',
  interfaceName: 'TextBlock',
  labels: { singular: 'Text', plural: 'Text' },
  fields: [
    {
      name: 'text',
      type: 'richText',
      label: 'Text',
      required: true,
      // The site's usual bold, italic and underline, with the toolbar always showing, and links
      // that go only where a button can
      editor: lexicalEditor({
        features: ({ rootFeatures }) => [
          ...rootFeatures.filter((feature) => feature.key !== 'link'),
          linkFeature({ strict: true }),
          HeadingFeature({ enabledHeadingSizes: ['h2', 'h3'] }),
          UnorderedListFeature(),
          OrderedListFeature(),
          FixedToolbarFeature(),
        ],
      }),
      validate: validateLinks,
      admin: {
        description: 'Choose Heading 2 for a heading and Heading 3 for one under it.',
      },
    },
  ],
}
