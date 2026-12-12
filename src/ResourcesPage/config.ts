import type { Access, GlobalConfig } from 'payload'

import { photo } from '@/fields/photo'
import { previewPath } from '@/utilities/generatePreviewPath'
import { RESOURCES_DEFAULTS, RESOURCES_DESCRIPTION } from './defaults'
import { noteDraftSave, revalidateResourcesPage } from './hooks/revalidateResourcesPage'

/** Signed-in people read drafts too; everyone else only what's published. */
const publishedOrSignedIn: Access = ({ req }) =>
  req.user ? true : { _status: { equals: 'published' } }

const preview = () => previewPath('/resources')

/**
 * What the Resources page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The new hymns and the latest bulletins come from
 * Hymns and Bulletins by themselves.
 */
export const ResourcesPage: GlobalConfig = {
  slug: 'resources-page',
  label: 'Resources page',
  admin: {
    description:
      'What the Resources page says, and its photo. The new hymns come from Hymns, and the ' +
      'latest bulletins come from Bulletins. They appear by themselves. To go back to an older ' +
      'version, restore one marked Previously Published. Restoring a Draft or Autosave takes the ' +
      'page off the site until you publish again.',
    livePreview: { url: preview },
    preview,
  },
  access: {
    read: publishedOrSignedIn,
  },
  versions: {
    drafts: {
      autosave: {
        // Often enough for the live preview to follow typing
        interval: 100,
      },
    },
    max: 50,
  },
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
          name: 'hymns',
          label: 'New hymns',
          description:
            'The band under the photo. The hymns in it are the three newest in Hymns (in the ' +
            'left menu). To add a hymn, go to Hymns.',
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
            'Bulletins, saved from the Google Doc every Sunday at 10:30 am.',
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
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for the Resources page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'What search results and shared links show under the church’s name. Leave ' +
                  `empty to use “${RESOURCES_DESCRIPTION}”`,
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Shown when someone shares the Resources page. Leave empty to use the site’s ' +
                'usual picture.',
            }),
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [noteDraftSave],
    afterChange: [revalidateResourcesPage],
  },
}
