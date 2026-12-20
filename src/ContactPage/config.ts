import type { GlobalConfig } from 'payload'

import { heroPhoto, metaTab, pageGlobalBase } from '@/utilities/pageGlobal'
import { CONTACT_DEFAULTS, CONTACT_DESCRIPTION } from './defaults'

/**
 * What the Contact page says, and its photo, in tabs in the order the page shows them. The page
 * is fixed: editors change words and the photo. The address, phone number and email address come
 * from Site settings, and the service times from the About page's Services, with their names and
 * times from the church's Google Calendar.
 */
export const ContactPage: GlobalConfig = {
  ...pageGlobalBase(
    'contact-page',
    '/contact',
    'What the Contact page says, and its photo. The address, phone number and email address come ' +
      'from Site settings (in the left menu). The service times come from the About page’s ' +
      'Services, with their names and times from the church’s Google Calendar.',
  ),
  label: 'Contact page',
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
            heroPhoto('short'),
          ],
        },
        {
          name: 'body',
          label: 'Words on the page',
          description:
            'The words above the church’s address, phone number and email address (from Site ' +
            'settings), its service times (from the About page’s Services) and the map.',
          fields: [
            {
              name: 'intro',
              type: 'textarea',
              label: 'Introduction',
              maxLength: 400,
              defaultValue: CONTACT_DEFAULTS.body.intro,
              admin: {
                description:
                  'Optional. A sentence or two welcoming people. A blank line starts a new ' +
                  'paragraph.',
              },
            },
            {
              name: 'note',
              type: 'textarea',
              label: 'Note',
              maxLength: 300,
              defaultValue: CONTACT_DEFAULTS.body.note,
              admin: {
                description:
                  'Optional. Shown in a highlighted box under the introduction, for something ' +
                  'people should notice, like how to reach the pastor. Leave empty to show no box.',
              },
            },
          ],
        },
        metaTab({ pageName: 'Contact page', fallback: CONTACT_DESCRIPTION }),
      ],
    },
  ],
}
