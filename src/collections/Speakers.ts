import type { CollectionConfig } from 'payload'

import { anyone } from '../access/anyone'
import { authenticated } from '../access/authenticated'
import { slugField } from 'payload'
import { refreshSermonsOnRename, revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

export const Speakers: CollectionConfig<'speakers'> = {
  slug: 'speakers',
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  defaultPopulate: {
    name: true,
    slug: true,
  },
  admin: {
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
    afterChange: [refreshSermonsOnRename('speaker', 'name'), revalidateSermonLists],
    afterDelete: [revalidateSermonLists],
  },
}
