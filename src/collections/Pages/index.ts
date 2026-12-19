import type {
  BlocksFieldValidation,
  CollectionConfig,
  Field,
  TextFieldSingleValidation,
} from 'payload'
import { slugField } from 'payload'
import { blocks, text } from 'payload/shared'

import { editorsOf, hiddenUnlessReader, publishedOrReadersOf, readersOf } from '@/access/byRole'
import { PAGE_BLOCKS } from '@/blocks'
import { addressSlug } from '@/fields/addressSlug'
import { photo } from '@/fields/photo'
import { capPublicReads } from '@/hooks/capPublicReads'
import { MENU_GROUPS } from '@/utilities/adminMenu'
import { isBuiltInPageSlug } from '@/utilities/builtInPages'
import { noteLiveState } from '@/utilities/draftSaves'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { keepLinkedPages, keepLinkedPagesOnDelete, noteSaveKind } from './hooks/keepLinkedPages'
import { revalidateDelete, revalidatePage } from './hooks/revalidatePage'

/** Turns down an address the site already uses for one of its own pages, like /about */
const validatePageSlug: TextFieldSingleValidation = (value, options) => {
  if (isBuiltInPageSlug(value)) {
    return (
      `/${value?.trim().toLowerCase()} is already one of the site’s own pages, so this page ` +
      'would never show. Give it another Address, in the sidebar.'
    )
  }
  return text(value, options)
}

// Labeled Address, with its help shown under it, as on sermons, speakers and series
const pageAddress = addressSlug({
  whose: 'the page’s',
  example: { slug: 'missions', path: '/missions' },
  madeFrom:
    'Made from the title until you change it. Once the page is published and linked, changing ' +
    'this breaks links to the old address.',
})

const withSlugCheck = (field: Field): Field =>
  field.type === 'text' && field.name === 'slug' && !field.hasMany
    ? { ...field, validate: validatePageSlug }
    : field

const HEADING_FIRST =
  'Start the page with a Page heading (drag it to the top), and use only one: the site’s ' +
  'pages each have one heading, at the top.'

/** The page starts with its heading, which the header lies over, and has only one */
export const validateLayout: BlocksFieldValidation = (value, options) => {
  const types = (Array.isArray(value) ? value : []).map(
    (block) => (block as { blockType?: string } | null)?.blockType,
  )
  if (types.length > 0 && (types[0] !== 'pageHeading' || types.lastIndexOf('pageHeading') > 0)) {
    return HEADING_FIRST
  }
  return blocks(value, options)
}

/**
 * Extra pages, like About the Pastor or Missions, at their own address (/missions). Each is made
 * of the same sections the site's fixed pages are built from, in any order, after its heading.
 * The home, About, Sermons, Resources and Contact pages aren't here: each has its own place in the
 * admin. Nothing links to a new page until an editor adds it to Menu links or points a button at
 * it.
 */
export const Pages: CollectionConfig<'pages'> = {
  slug: 'pages',
  labels: { singular: 'Page', plural: 'Pages' },
  access: {
    create: editorsOf('pages'),
    delete: editorsOf('pages'),
    read: publishedOrReadersOf('pages'),
    readVersions: readersOf('pages'),
    update: editorsOf('pages'),
  },
  admin: {
    hidden: hiddenUnlessReader('pages'),
    group: MENU_GROUPS.website,
    defaultColumns: ['title', 'slug', '_status', 'updatedAt'],
    description:
      'Extra pages, like About the Pastor or Missions, built from sections in any order. The ' +
      'home, About, Sermons, Resources and Contact pages have their own places in the menu on ' +
      'the left. Nothing links to a new page until you add it to Menu links or point a button ' +
      'at it.',
    livePreview: {
      url: ({ data, req }) => generatePreviewPath({ slug: data?.slug, collection: 'pages', req }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({ slug: data?.slug as string, collection: 'pages', req }),
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Title',
      required: true,
      maxLength: 60,
      admin: {
        description:
          'The page’s name, in browser tabs and search results. It’s also its heading, unless ' +
          'the Page heading has one of its own.',
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Content',
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              label: 'Sections',
              labels: { singular: 'Section', plural: 'Sections' },
              blocks: PAGE_BLOCKS,
              required: true,
              defaultValue: [{ blockType: 'pageHeading', size: 'short' }],
              validate: validateLayout,
              admin: {
                description:
                  'The page from top to bottom: its heading first, then any other sections, in ' +
                  'any order. Drag a section to move it.',
              },
            },
          ],
        },
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for this page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'Optional. What search results show under the page title. Leave empty to use ' +
                  'the introduction under the heading.',
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Optional. Shown when someone shares this page. Leave empty to use the site’s ' +
                'usual picture.',
            }),
          ],
        },
      ],
    },
    slugField({
      overrides: (row) => {
        const address = pageAddress(row)
        return { ...address, fields: address.fields.map(withSlugCheck) }
      },
    }),
  ],
  hooks: {
    beforeOperation: [capPublicReads(), noteSaveKind],
    // noteLiveState notes what the site shows of the page until now, which keepLinkedPages and
    // revalidatePage read, so it comes first
    beforeChange: [noteLiveState, keepLinkedPages],
    afterChange: [revalidatePage],
    beforeDelete: [keepLinkedPagesOnDelete],
    afterDelete: [revalidateDelete],
  },
  versions: {
    drafts: {
      autosave: {
        // Often enough for the live preview to follow typing
        interval: 100,
      },
    },
    maxPerDoc: 50,
  },
}
