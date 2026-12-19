import type { GlobalConfig } from 'payload'

import { editorsOf, hiddenUnlessReader, publishedOrReadersOf, readersOf } from '@/access/byRole'
import { photo } from '@/fields/photo'
import { previewPath } from '@/utilities/generatePreviewPath'
import { noteDraftSave, PAGE_VERSIONS, revalidatePageGlobal } from '@/utilities/pageGlobal'
import { SERMONS_DEFAULTS, SERMONS_DESCRIPTION } from './defaults'

const preview = () => previewPath('/sermons')

/**
 * What the Sermons page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The sermons, the search and the filters come from
 * Sermons by themselves.
 */
export const SermonsPage: GlobalConfig = {
  slug: 'sermons-page',
  label: 'Sermons page',
  admin: {
    hidden: hiddenUnlessReader('sermons-page'),
    description:
      'What the Sermons page says, and its photo. The latest sermon and the list of all sermons ' +
      'come from Sermons, which those with the Sermons role add. They appear by themselves. To ' +
      'go back to an older version, restore one marked Previously Published. Restoring a Draft ' +
      'or Autosave takes the page off the site until you publish again.',
    livePreview: { url: preview },
    preview,
  },
  access: {
    read: publishedOrReadersOf('sermons-page'),
    readVersions: readersOf('sermons-page'),
    update: editorsOf('sermons-page'),
  },
  versions: PAGE_VERSIONS,
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          name: 'hero',
          label: 'Top of the page',
          description: 'The big photo at the top, with the page’s heading.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: SERMONS_DEFAULTS.hero.heading,
              admin: {
                description:
                  'A word or two in large type over the photo. Screen readers say “Sermons:” ' +
                  'before it, so it names the page for people who can’t see it.',
              },
            },
            photo({
              name: 'photo',
              label: 'Photo',
              description:
                'A wide photo, at least 2000 pixels across. It’s darkened with navy so the words ' +
                'stand out. Leave empty to use the built-in photo.',
            }),
          ],
        },
        {
          name: 'latest',
          label: 'Latest sermon',
          description:
            'The navy band under the photo, with the newest published sermon in Sermons. It shows ' +
            'only on the first page of the list, newest first, when nobody is searching or ' +
            'filtering.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: SERMONS_DEFAULTS.latest.heading,
            },
            {
              name: 'intro',
              type: 'textarea',
              label: 'Introduction',
              maxLength: 300,
              defaultValue: SERMONS_DEFAULTS.latest.intro,
              admin: {
                description:
                  'A sentence under the heading. A blank line starts a new paragraph. Leave empty ' +
                  'to show none.',
              },
            },
          ],
        },
        {
          name: 'archive',
          label: 'Sermon archive',
          description:
            'The list of all sermons, with the search and filters. The “Browse by series, speaker ' +
            'or service” links under the heading are always there.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: SERMONS_DEFAULTS.archive.heading,
            },
            {
              name: 'intro',
              type: 'textarea',
              label: 'Introduction (optional)',
              maxLength: 300,
              admin: {
                description:
                  'A sentence or two under the heading, above the “Browse by” links. A blank line ' +
                  'starts a new paragraph. Leave empty to show none.',
              },
            },
          ],
        },
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for the Sermons page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'What search results and shared links show under the church’s name. Leave ' +
                  `empty to use “${SERMONS_DESCRIPTION}”`,
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Shown when someone shares the Sermons page. Leave empty to use the site’s usual ' +
                'picture.',
            }),
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [noteDraftSave],
    afterChange: [revalidatePageGlobal('/sermons')],
  },
}
