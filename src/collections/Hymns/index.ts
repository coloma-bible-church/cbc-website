import type { CollectionConfig, FieldHook, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { anyone } from '../../access/anyone'
import { editorsOf, hiddenUnlessReader } from '../../access/byRole'
import { FUTURE_HYMN_WARNING, futureDateWarning } from '../../fields/warnings'
import { capPublicReads } from '../../hooks/capPublicReads'
import { YOUTUBE_URL_ERROR, isYouTubeUrl } from '../../hymns/youtube'
import { MENU_GROUPS } from '../../utilities/adminMenu'
import { dayOf, fromLocal } from '../../utilities/churchTime'
import { revalidateDeletedHymn, revalidateHymns } from './hooks/revalidateHymns'

/**
 * A day stored as noon in Coloma, so hymns introduced the same day sort by when they were added. A
 * bare YYYY-MM-DD is that day; the date picker sends noon UTC of the day picked, the same day here.
 */
const noonOn = (value: Date | string) => fromLocal(dayOf(value), '12:00').toISOString()

const storeAsDay: FieldHook = ({ value }) =>
  (typeof value === 'string' || value instanceof Date) && !Number.isNaN(new Date(value).getTime())
    ? noonOn(value)
    : value

export const validateYouTubeUrl: TextFieldSingleValidation = (value, options) => {
  if (value && !isYouTubeUrl(value)) return YOUTUBE_URL_ERROR
  return text(value, options)
}

/**
 * Hymns the church has started singing, newest first. The home page shows the three newest, each
 * linked to its recording on YouTube if it has one. No drafts: a hymn is a title and a link, so
 * saving one puts it on the site.
 */
export const Hymns: CollectionConfig<'hymns'> = {
  slug: 'hymns',
  labels: { singular: 'Hymn', plural: 'Hymns' },
  access: {
    create: editorsOf('hymns'),
    delete: editorsOf('hymns'),
    read: anyone,
    update: editorsOf('hymns'),
  },
  defaultSort: '-introduced',
  admin: {
    hidden: hiddenUnlessReader('hymns'),
    group: MENU_GROUPS.office,
    useAsTitle: 'title',
    defaultColumns: ['title', 'introduced', 'youtubeUrl'],
    description:
      'Hymns the church has started singing. The three newest appear on the home page and the ' +
      'Resources page.',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Title',
      required: true,
      maxLength: 120,
      admin: { placeholder: 'Be Thou My Vision' },
    },
    {
      name: 'youtubeUrl',
      type: 'text',
      label: 'YouTube link',
      validate: validateYouTubeUrl,
      hooks: {
        beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim() : value)],
      },
      admin: {
        placeholder: 'https://www.youtube.com/watch?v=…',
        description:
          'Optional. A recording of the hymn on YouTube. Leave empty if there isn’t one: the ' +
          'title then shows without a link.',
      },
    },
    {
      name: 'introduced',
      type: 'date',
      label: 'Date introduced',
      required: true,
      index: true,
      defaultValue: () => noonOn(new Date()),
      hooks: { beforeValidate: [storeAsDay] },
      admin: {
        date: { pickerAppearance: 'dayOnly', displayFormat: 'MMMM d, yyyy' },
        description: 'When the church started singing it. The newest ones show first.',
        // A day after today is allowed, but saving shows the hymn at once, first
        components: { afterInput: [futureDateWarning(FUTURE_HYMN_WARNING)] },
      },
    },
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    afterChange: [revalidateHymns],
    afterDelete: [revalidateDeletedHymn],
  },
}
