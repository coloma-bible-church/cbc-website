import type { Access, GlobalConfig } from 'payload'

import { photo } from '@/fields/photo'
import { previewPath } from '@/utilities/generatePreviewPath'
import { CONTACT_DEFAULTS, CONTACT_DESCRIPTION } from './defaults'
import { noteDraftSave, revalidateContactPage } from './hooks/revalidateContactPage'

/** Signed-in people read drafts too; everyone else only what's published. */
const publishedOrSignedIn: Access = ({ req }) =>
  req.user ? true : { _status: { equals: 'published' } }

const preview = () => previewPath('/contact')

/**
 * What the Contact page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The address, phone number, email address and
 * service times come from Site settings.
 */
export const ContactPage: GlobalConfig = {
  slug: 'contact-page',
  label: 'Contact page',
  admin: {
    description:
      'What the Contact page says, and its photo. The address, phone number, email address and ' +
      'service times come from Site settings (in the left menu), so they’re the same as on the ' +
      'home page. The About page’s Services have their own times: change a time there too. ' +
      'To go back to an older version, restore one marked Previously Published. ' +
      'Restoring a Draft or Autosave takes the page off the site until you publish again.',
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
              defaultValue: CONTACT_DEFAULTS.hero.heading,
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
          name: 'body',
          label: 'Words on the page',
          description:
            'The words above the church’s address, phone number, email address and service times ' +
            '(those come from Site settings) and the map.',
          fields: [
            {
              name: 'intro',
              type: 'textarea',
              label: 'Introduction',
              maxLength: 400,
              defaultValue: CONTACT_DEFAULTS.body.intro,
              admin: {
                description:
                  'A sentence or two welcoming people. A blank line starts a new paragraph.',
              },
            },
            {
              name: 'note',
              type: 'textarea',
              label: 'Note (optional)',
              maxLength: 300,
              defaultValue: CONTACT_DEFAULTS.body.note,
              admin: {
                description:
                  'Shown in a highlighted box under the introduction, for something people ' +
                  'should notice, like how to reach the pastor. Leave empty to show no box.',
              },
            },
          ],
        },
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for the Contact page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'What search results and shared links show under the church’s name. Leave ' +
                  `empty to use “${CONTACT_DESCRIPTION}”`,
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Shown when someone shares the Contact page. Leave empty to use the site’s ' +
                'usual picture.',
            }),
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [noteDraftSave],
    afterChange: [revalidateContactPage],
  },
}
