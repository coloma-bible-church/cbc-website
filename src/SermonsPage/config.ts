import type { GlobalConfig } from 'payload'

import { heroPhoto, metaTab, pageGlobalBase } from '@/utilities/pageGlobal'
import { SERMONS_DEFAULTS, SERMONS_DESCRIPTION } from './defaults'

/**
 * What the Sermons page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The sermons, the search and the filters come from
 * Sermons by themselves.
 */
export const SermonsPage: GlobalConfig = {
  ...pageGlobalBase(
    'sermons-page',
    '/sermons',
    'What the Sermons page says, and its photo. The latest sermon and the list of all sermons ' +
      'come from Sermons, which those with the Sermons role add. They appear by themselves.',
  ),
  label: 'Sermons page',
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
            heroPhoto('short'),
          ],
        },
        {
          name: 'latest',
          label: 'Latest sermon',
          description:
            'The navy band under the photo, with the newest published sermon that has a ' +
            'recording. It shows only on the first page of the list, newest first, when nobody ' +
            'is searching or filtering.',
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
                  'Optional. A sentence under the heading. A blank line starts a new paragraph. ' +
                  'Leave empty to show none.',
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
              label: 'Introduction',
              maxLength: 300,
              admin: {
                description:
                  'Optional. A sentence or two under the heading, above the “Browse by” links. A ' +
                  'blank line starts a new paragraph. Leave empty to show none.',
              },
            },
          ],
        },
        metaTab({ pageName: 'Sermons page', fallback: SERMONS_DESCRIPTION }),
      ],
    },
  ],
}
