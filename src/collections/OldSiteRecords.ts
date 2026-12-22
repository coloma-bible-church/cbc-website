import type { CollectionBeforeChangeHook, CollectionConfig } from 'payload'

import { hiddenUnlessReader, readersOf } from '../access/byRole'
import type { OldSiteRecord as OldSiteRecordDoc } from '../payload-types'
import { searchTextOf } from '../sermons/oldSite'
import { MENU_GROUPS } from '../utilities/adminMenu'

// Shows a json field's value as text. Payload's own editor would load its code from another website
// (cdn.jsdelivr.net) into the signed-in admin
const DATA_FIELD = '@/collections/OldSiteData#OldSiteData'

// On update, data holds only the fields being changed
const setSearchText: CollectionBeforeChangeHook<OldSiteRecordDoc> = ({ data, originalDoc }) => {
  const value = <K extends keyof OldSiteRecordDoc>(key: K) =>
    key in data ? data[key] : originalDoc?.[key]
  return { ...data, searchText: searchTextOf(value('title'), value('data'), value('fileTags')) }
}

/**
 * Everything the old Church Plant Media site had for each sermon and file, as the import found it,
 * for looking into what the old site left unclear. Only the import writes them.
 */
export const OldSiteRecords: CollectionConfig<'old-site-records'> = {
  slug: 'old-site-records',
  labels: { singular: 'Old site record', plural: 'Old site records' },
  access: {
    create: () => false,
    delete: () => false,
    read: readersOf('old-site-records'),
    update: () => false,
  },
  admin: {
    hidden: hiddenUnlessReader('old-site-records'),
    // Only of use for looking back at the old site, so kept apart from the sermons, at the end of
    // the menu
    group: MENU_GROUPS.admin,
    useAsTitle: 'title',
    defaultColumns: ['title', 'kind', 'oldId'],
    listSearchableFields: ['title', 'searchText'],
    description:
      'Every sermon and file of the old Church Plant Media site, with everything its admin showed ' +
      'for it, kept as the import found it. Search finds any of it, e.g. who uploaded a file.',
  },
  fields: [
    {
      name: 'kind',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: 'Sermon', value: 'sermon' },
        { label: 'File', value: 'file' },
      ],
    },
    {
      name: 'oldId',
      label: 'Id on the old site',
      type: 'number',
      required: true,
      index: true,
    },
    {
      name: 'title',
      type: 'text',
      admin: { description: 'The sermon’s title or the file’s name on the old site' },
    },
    {
      name: 'sermon',
      type: 'relationship',
      relationTo: 'sermons',
      maxDepth: 0,
      admin: { condition: (data) => data?.kind === 'sermon' },
    },
    {
      name: 'recording',
      type: 'relationship',
      relationTo: 'sermon-audio',
      maxDepth: 0,
      admin: { condition: (data) => data?.kind === 'file' },
    },
    {
      name: 'data',
      label: 'On the old site',
      type: 'json',
      admin: {
        components: { Field: DATA_FIELD },
        description:
          'Its row in the old admin’s list, every field of its page there, and any other details ' +
          'the page showed, such as who uploaded a file and when',
      },
    },
    {
      name: 'fileTags',
      label: 'Tags in the file',
      type: 'json',
      admin: {
        components: { Field: DATA_FIELD },
        condition: (data) => Boolean(data?.fileTags),
        description:
          'What the recording says about itself (its ID3 or MP4 tags), e.g. a preacher’s name as ' +
          'its artist. The copy on this site has them too.',
      },
    },
    { name: 'searchText', type: 'text', admin: { hidden: true } },
  ],
  hooks: {
    beforeChange: [setSearchText],
  },
}
