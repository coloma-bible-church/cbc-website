import type { CollectionConfig } from 'payload'

import { anyone } from '../access/anyone'
import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { slugField } from 'payload'
import { addressSlug } from '../fields/addressSlug'
import { photo } from '../fields/photo'
import { capPublicReads } from '../hooks/capPublicReads'
import { MENU_GROUPS } from '../utilities/adminMenu'
import { kebab } from '../sermons/services'
import { speakerPath } from '../sermons/urls'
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
    group: MENU_GROUPS.sermons,
    useAsTitle: 'name',
    defaultColumns: ['name', 'role'],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: 'Name',
      required: true,
      maxLength: 80,
      admin: { description: 'Shown on their page and with each of their sermons.' },
    },
    {
      name: 'role',
      type: 'text',
      label: 'Role',
      maxLength: 60,
      admin: {
        description:
          'Optional. Shown under their name on their page, for example “Pastor” or ' +
          '“Guest speaker”.',
      },
    },
    photo({
      name: 'photo',
      label: 'Photo',
      sermonsRole: true,
      description:
        'Optional. Shown round beside their name on their page (under it on phones). A square ' +
        'photo of their face works best.',
    }),
    {
      name: 'bio',
      type: 'textarea',
      label: 'Bio',
      maxLength: 2000,
      admin: {
        description:
          'Optional. A few sentences about them, shown on their page and in search results.',
      },
    },
    slugField({
      useAsSlug: 'name',
      overrides: addressSlug({
        whose: 'their page’s',
        example: { slug: 'john-smith', path: speakerPath({ slug: 'john-smith' }) },
        madeFrom: 'Made from the name when they’re first saved.',
      }),
    }),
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
