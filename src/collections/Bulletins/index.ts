import type { CollectionConfig, TextFieldSingleValidation } from 'payload'

import { text } from 'payload/shared'

import { authenticated } from '../../access/authenticated'
import { authenticatedOrPublished } from '../../access/authenticatedOrPublished'
import { nextWeek } from '../../bulletins/dates'
import { WEEKLY_SERVICES } from '../../bulletins/services'
import { capPublicReads } from '../../hooks/capPublicReads'
import { parseReference } from '../../sermons/bible'
import { SERVICES } from '../../sermons/services'
import { generatePreviewPath } from '../../utilities/generatePreviewPath'
import { dateAndSlug, oneBulletinADay } from './hooks/bulletinDate'
import { refusePrayerRequests } from './hooks/refusePrayerRequests'
import { revalidateBulletin, revalidateBulletinDelete } from './hooks/revalidateBulletin'

/**
 * A Bible reference, such as "John 8:12–30", or nothing. It's shown as typed: the church writes
 * "Psalm 46", where the sermon pages' tidied form would say "Psalms 46".
 */
export const bibleReference: TextFieldSingleValidation = (value, options) => {
  if (value?.trim() && !parseReference(value)) {
    return 'Enter a Bible reference, such as John 8:12–30, Psalm 46 or Joshua 18–19.'
  }
  return text(value, options)
}

const rowLabel = (field: string, fallback: string) => ({
  path: '@/collections/Bulletins/RowLabel#RowLabel',
  clientProps: { field, fallback },
})

export const Bulletins: CollectionConfig<'bulletins'> = {
  slug: 'bulletins',
  access: {
    create: authenticated,
    delete: authenticated,
    read: authenticatedOrPublished,
    update: authenticated,
  },
  defaultPopulate: {
    date: true,
    slug: true,
  },
  defaultSort: '-date',
  admin: {
    useAsTitle: 'date',
    defaultColumns: ['date', 'note', '_status', 'updatedAt'],
    description:
      'The weekly bulletin: each service’s order, the congregational reading and the ' +
      'announcements. Published bulletins are public at /bulletins, and the latest at /bulletin.',
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'bulletins',
        req,
      }),
  },
  fields: [
    {
      // Top level, not in a row, so the admin formats it as the bulletin's title
      name: 'date',
      type: 'date',
      required: true,
      index: true,
      admin: {
        date: { pickerAppearance: 'dayOnly', displayFormat: 'MMMM d, yyyy' },
        description: 'The Sunday it’s for. Its address on the site is /bulletins/ and this date.',
      },
      // Duplicating last week's bulletin starts next week's
      hooks: { beforeDuplicate: [({ value }) => nextWeek(value) ?? value] },
    },
    {
      name: 'note',
      type: 'textarea',
      maxLength: 500,
      admin: {
        description: 'Shown under the date, e.g. a change to the usual services. Optional.',
      },
    },
    {
      name: 'services',
      type: 'array',
      maxRows: 8,
      labels: { singular: 'Service', plural: 'Services' },
      // A new bulletin starts with the weekly services, ready for their items
      defaultValue: WEEKLY_SERVICES.map(({ name, service }) => ({ name, service, items: [] })),
      admin: {
        components: { RowLabel: rowLabel('name', 'Service') },
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'name',
              type: 'text',
              required: true,
              maxLength: 100,
              admin: { width: '40%' },
            },
            {
              name: 'time',
              type: 'text',
              maxLength: 40,
              admin: {
                width: '20%',
                placeholder: 'Usual time',
                description: 'e.g. 11:00 AM. Leave empty for the usual time of its sermons.',
              },
            },
            {
              name: 'service',
              type: 'select',
              label: 'Sermon service',
              options: SERVICES.map(({ value, label }) => ({ value, label })),
              admin: {
                width: '40%',
                description:
                  'The service its sermon is filed under. Its Sermon line then links to that ' +
                  'day’s sermon once it’s on the site.',
              },
            },
          ],
        },
        {
          name: 'items',
          type: 'array',
          maxRows: 30,
          labels: { singular: 'Item', plural: 'Items' },
          admin: {
            components: { RowLabel: rowLabel('label', 'Item') },
            description:
              'In order. A line labelled “Sermon” links to the sermon once it’s on the site.',
          },
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'label',
                  type: 'text',
                  required: true,
                  maxLength: 100,
                  admin: { width: '35%', placeholder: 'e.g. Hymn #53' },
                },
                {
                  name: 'detail',
                  type: 'text',
                  maxLength: 200,
                  admin: { width: '40%', placeholder: 'e.g. A Mighty Fortress Is Our God' },
                },
                {
                  name: 'passage',
                  type: 'text',
                  maxLength: 60,
                  validate: bibleReference,
                  admin: { width: '25%', placeholder: 'e.g. Psalm 46:1–3' },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'reading',
      type: 'group',
      label: 'Congregational Scripture reading',
      fields: [
        {
          name: 'reference',
          type: 'text',
          maxLength: 60,
          validate: bibleReference,
          admin: { placeholder: 'e.g. Psalm 46' },
        },
        {
          name: 'text',
          type: 'textarea',
          maxLength: 6000,
          admin: {
            description:
              'The passage as the congregation reads it. Line breaks are kept. Check that the ' +
              'translation’s terms allow showing it online.',
          },
        },
      ],
    },
    {
      name: 'announcements',
      type: 'array',
      maxRows: 20,
      labels: { singular: 'Announcement', plural: 'Announcements' },
      admin: {
        components: { RowLabel: rowLabel('title', 'Announcement') },
        description:
          'Anyone can read these online, for as long as the bulletin stays published. Only name ' +
          'people who have agreed to it. Prayer requests never go on the website.',
      },
      fields: [
        {
          name: 'title',
          type: 'text',
          maxLength: 100,
        },
        {
          name: 'text',
          type: 'textarea',
          required: true,
          maxLength: 1500,
        },
      ],
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Generated from the date',
      },
    },
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    // The slug is required, so it's filled in before validation
    beforeValidate: [dateAndSlug],
    beforeChange: [refusePrayerRequests, oneBulletinADay],
    afterChange: [revalidateBulletin],
    afterDelete: [revalidateBulletinDelete],
  },
  versions: {
    // No autosave: each autosave writes a version, which costs Cosmos DB throughput
    drafts: {
      schedulePublish: true,
    },
    maxPerDoc: 10,
  },
}
