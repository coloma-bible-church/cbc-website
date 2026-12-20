import type { GlobalConfig } from 'payload'

import { SNAPSHOT_WINDOW } from '@/bulletins/sunday'
import { heroPhoto, metaTab, pageGlobalBase } from '@/utilities/pageGlobal'
import { RESOURCES_DEFAULTS, RESOURCES_DESCRIPTION } from './defaults'

/**
 * What the Resources page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The new hymns and the latest bulletins come from
 * Hymns and Bulletins by themselves.
 */
export const ResourcesPage: GlobalConfig = {
  ...pageGlobalBase(
    'resources-page',
    '/resources',
    'What the Resources page says, and its photo. The new hymns come from Hymns, and the ' +
      'latest bulletins come from Bulletins. They appear by themselves.',
  ),
  label: 'Resources page',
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
              defaultValue: RESOURCES_DEFAULTS.hero.heading,
              admin: { description: 'A word or two in large type over the photo.' },
            },
            heroPhoto('short'),
          ],
        },
        {
          name: 'hymns',
          label: 'New hymns',
          description:
            'The band under the photo. The hymns in it are the three newest in Hymns, where ' +
            'those with the Office role add them.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: RESOURCES_DEFAULTS.hymns.heading,
            },
          ],
        },
        {
          name: 'bulletins',
          label: 'Latest bulletins',
          description:
            'The orange band at the bottom. The bulletins in it are the three newest in ' +
            `Bulletins, saved from the Google Doc every Sunday ${SNAPSHOT_WINDOW}.`,
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: RESOURCES_DEFAULTS.bulletins.heading,
            },
          ],
        },
        metaTab({ pageName: 'Resources page', fallback: RESOURCES_DESCRIPTION }),
      ],
    },
  ],
}
