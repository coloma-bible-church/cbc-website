import type { Block } from 'payload'
import {
  FixedToolbarFeature,
  HeadingFeature,
  lexicalEditor,
  OrderedListFeature,
  UnorderedListFeature,
} from '@payloadcms/richtext-lexical'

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
      // The site's usual bold, italic, underline and links, with the toolbar always showing
      editor: lexicalEditor({
        features: ({ rootFeatures }) => [
          ...rootFeatures,
          HeadingFeature({ enabledHeadingSizes: ['h2', 'h3'] }),
          UnorderedListFeature(),
          OrderedListFeature(),
          FixedToolbarFeature(),
        ],
      }),
      admin: {
        description:
          'Choose Heading 2 for a heading and Heading 3 for one under it. A link to a page on ' +
          'this website starts with /, like /about.',
      },
    },
  ],
}
