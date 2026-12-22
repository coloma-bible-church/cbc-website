import type { CollectionConfig } from 'payload'

import { anyone } from '../access/anyone'
import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { slugField } from 'payload'
import { addressSlug } from '../fields/addressSlug'
import { photo } from '../fields/photo'
import { capPublicReads } from '../hooks/capPublicReads'
import { MENU_GROUPS } from '../utilities/adminMenu'
import { kebab } from '../sermons/services'
import { seriesPath } from '../sermons/urls'
import { keepWhatSermonsUse } from './Sermons/hooks/keepWhatSermonsUse'
import { refreshSermonsOnRename, revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

export const Series: CollectionConfig<'series'> = {
  slug: 'series',
  labels: {
    singular: 'Series',
    plural: 'Series',
  },
  access: {
    create: editorsOf('series'),
    delete: editorsOf('series'),
    read: anyone,
    update: editorsOf('series'),
  },
  defaultPopulate: {
    title: true,
    slug: true,
  },
  admin: {
    hidden: hiddenUnlessReader('series'),
    group: MENU_GROUPS.sermons,
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Title',
      required: true,
      maxLength: 120,
      admin: { description: 'Shown on its page and with each of its sermons.' },
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'Description',
      maxLength: 2000,
      admin: {
        description:
          'Optional. A few sentences about the series, shown on its page and in search results.',
      },
    },
    photo({
      name: 'image',
      label: 'Image',
      sermonsRole: true,
      description:
        'Optional. Shown beside the series’ title on its page (under it on phones), cropped to ' +
        '16 wide by 9 tall.',
    }),
    slugField({
      overrides: addressSlug({
        whose: 'the series’',
        example: { slug: 'romans', path: seriesPath({ slug: 'romans' }) },
        madeFrom: 'Made from the title when it’s first saved.',
      }),
    }),
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    // The slug field's own hook fills it in after the required check runs, so do it first
    beforeValidate: [
      ({ data }) =>
        data && !data.slug && data.title ? { ...data, slug: kebab(data.title) } : data,
    ],
    afterChange: [refreshSermonsOnRename('series', 'title'), revalidateSermonLists],
    beforeDelete: [keepWhatSermonsUse('series', 'series')],
    afterDelete: [revalidateSermonLists],
  },
}
