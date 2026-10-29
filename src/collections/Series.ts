import type { CollectionConfig } from 'payload'

import { anyone } from '../access/anyone'
import { authenticated } from '../access/authenticated'
import { slugField } from 'payload'
import { capPublicReads } from '../hooks/capPublicReads'
import { kebab } from '../sermons/services'
import { keepWhatSermonsUse } from './Sermons/hooks/keepWhatSermonsUse'
import { refreshSermonsOnRename, revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

export const Series: CollectionConfig<'series'> = {
  slug: 'series',
  labels: {
    singular: 'Series',
    plural: 'Series',
  },
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  defaultPopulate: {
    title: true,
    slug: true,
  },
  admin: {
    group: 'Sermons',
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'description',
      type: 'textarea',
    },
    {
      name: 'image',
      type: 'upload',
      relationTo: 'media',
    },
    slugField(),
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
