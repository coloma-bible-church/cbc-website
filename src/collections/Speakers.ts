import type { CollectionConfig } from 'payload'

import { anyone } from '../access/anyone'
import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { slugField } from 'payload'
import { capPublicReads } from '../hooks/capPublicReads'
import { kebab } from '../sermons/services'
import { keepWhatSermonsUse } from './Sermons/hooks/keepWhatSermonsUse'
import { refreshSermonsOnRename, revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

export const Speakers: CollectionConfig<'speakers'> = {
  slug: 'speakers',
  access: {
    create: editorsOf('speakers'),
    delete: editorsOf('speakers'),
    read: anyone,
    update: editorsOf('speakers'),
  },
  defaultPopulate: {
    name: true,
    slug: true,
  },
  admin: {
    hidden: hiddenUnlessReader('speakers'),
    group: 'Sermons',
    useAsTitle: 'name',
    defaultColumns: ['name', 'role'],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'role',
      type: 'text',
      admin: {
        description: 'For example "Pastor" or "Guest speaker"',
      },
    },
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'bio',
      type: 'textarea',
    },
    slugField({ useAsSlug: 'name' }),
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    // The slug field's own hook fills it in after the required check runs, so do it first
    beforeValidate: [
      ({ data }) => (data && !data.slug && data.name ? { ...data, slug: kebab(data.name) } : data),
    ],
    afterChange: [refreshSermonsOnRename('speaker', 'name'), revalidateSermonLists],
    beforeDelete: [keepWhatSermonsUse('speaker', 'speaker')],
    afterDelete: [revalidateSermonLists],
  },
}
