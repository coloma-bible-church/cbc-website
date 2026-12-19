import type { GlobalConfig } from 'payload'

import { SNAPSHOT_WINDOW } from '@/bulletins/sunday'
import { photo } from '@/fields/photo'
import { rowLabel } from '@/components/RowLabel/config'
import { siteLink, siteLinkFields } from '@/fields/siteLink'
import { heroPhoto, metaTab, pageGlobalBase } from '@/utilities/pageGlobal'
import { HOME_DEFAULTS } from './defaults'

/**
 * What the home page says, and its photos, in tabs in the order the page shows them. The design
 * is a fixed page, so editors fill in words and choose photos; they can't remove, add or reorder
 * its sections. The bulletin, the newest sermon and the newest hymns come from their own
 * collections, and the service times from the About page's Services, with their names and times
 * from the church's Google Calendar.
 */
export const HomePage: GlobalConfig = {
  ...pageGlobalBase(
    'home-page',
    '/',
    'What the home page says, and its photos. The service times come from the About page’s ' +
      'Services, with their names and times from the church’s Google Calendar. The bulletin, the ' +
      'newest sermon and the newest hymns appear by themselves.',
  ),
  label: 'Home page',
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          name: 'hero',
          label: 'Top of the page',
          description:
            'The big photo at the top, with the heading and buttons. The service times beside ' +
            'them come from the About page’s Services, with their names and times from the ' +
            'church’s Google Calendar.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 60,
              defaultValue: HOME_DEFAULTS.hero.heading,
              admin: { description: 'A few words in large type over the photo.' },
            },
            heroPhoto(),
            {
              name: 'buttons',
              type: 'array',
              label: 'Buttons',
              labels: { singular: 'Button', plural: 'Buttons' },
              maxRows: 2,
              defaultValue: HOME_DEFAULTS.hero.buttons,
              admin: {
                description: 'Optional. Up to two, under the heading. Drag a button to move it.',
                components: {
                  RowLabel: rowLabel({ from: 'label', noun: 'Button', numbered: true }),
                },
              },
              fields: siteLinkFields(),
            },
          ],
        },
        {
          label: 'Mission',
          description:
            'This comes from About page > Why and who > Why we exist. Change it there. ' +
            'The navy band under the photo shows the About page’s published words.',
          fields: [
            // No longer read: the band shows About page > Why and who > Why we exist. The column
            // stays for now so the previous build, still running during a deploy, can read it; a
            // later release drops it.
            {
              name: 'mission',
              type: 'textarea',
              admin: { hidden: true },
            },
          ],
        },
        {
          name: 'whatToExpect',
          label: 'What to expect',
          description:
            'A photo beside a heading, a few words, a short list and a button. The list echoes ' +
            'the About page’s Morning Worship lines (About page > Services), so when you ' +
            'change one, look at the other.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: HOME_DEFAULTS.whatToExpect.heading,
            },
            {
              name: 'intro',
              type: 'textarea',
              label: 'Introduction',
              required: true,
              maxLength: 200,
              defaultValue: HOME_DEFAULTS.whatToExpect.intro,
              admin: {
                description:
                  'Under the heading, above the list. A blank line starts a new paragraph.',
              },
            },
            {
              name: 'items',
              type: 'array',
              label: 'List',
              labels: { singular: 'Point', plural: 'Points' },
              // At least one: required, as minRows alone lets an empty list through
              required: true,
              minRows: 1,
              maxRows: 6,
              defaultValue: HOME_DEFAULTS.whatToExpect.items,
              admin: {
                description: 'Short points, one per row. Drag a row to move it.',
                components: { RowLabel: rowLabel({ from: 'text', noun: 'Point' }) },
              },
              fields: [
                {
                  name: 'text',
                  type: 'text',
                  label: 'Point',
                  required: true,
                  maxLength: 80,
                },
              ],
            },
            siteLink({
              name: 'button',
              label: 'Button',
              description: 'Under the list.',
              defaultValue: HOME_DEFAULTS.whatToExpect.button,
            }),
            photo({
              name: 'photo',
              label: 'Photo',
              description:
                'Optional. Shown beside the words on a computer, and above them, cropped wide, ' +
                'on a phone. In Media, set the photo’s focal point so the important part stays ' +
                'in view. Leave empty to use the built-in photo.',
            }),
          ],
        },
        {
          name: 'community',
          label: 'Our community',
          description:
            'The navy band with a heading and a line of words, and the row of photos under it.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 40,
              defaultValue: HOME_DEFAULTS.community.heading,
            },
            {
              name: 'text',
              type: 'text',
              label: 'Words under the heading',
              required: true,
              maxLength: 120,
              defaultValue: HOME_DEFAULTS.community.text,
            },
            photo({
              name: 'photos',
              label: 'Photos',
              hasMany: true,
              maxRows: 4,
              description:
                'Optional. Up to four photos in a row under the band. Photos about 4 wide by 3 ' +
                'tall look best. Leave empty to use the built-in photos.',
            }),
          ],
        },
        {
          name: 'panels',
          label: 'Bulletin, sermon and hymns',
          description:
            'The three colored boxes near the bottom. What’s in them appears by itself: the ' +
            `newest bulletin (saved from the Google Doc every Sunday ${SNAPSHOT_WINDOW}), the ` +
            'newest published sermon that has a recording, and the three newest hymns in Hymns.',
          fields: [
            {
              name: 'bulletinHeading',
              type: 'text',
              label: 'Bulletin heading',
              required: true,
              maxLength: 40,
              defaultValue: HOME_DEFAULTS.panels.bulletinHeading,
            },
            {
              name: 'sermonHeading',
              type: 'text',
              label: 'Sermon heading',
              required: true,
              maxLength: 40,
              defaultValue: HOME_DEFAULTS.panels.sermonHeading,
            },
            {
              name: 'hymnsHeading',
              type: 'text',
              label: 'Hymns heading',
              required: true,
              maxLength: 40,
              defaultValue: HOME_DEFAULTS.panels.hymnsHeading,
            },
          ],
        },
        metaTab({
          pageName: 'home page',
          fallback: {
            made:
              'one made from the address in Site settings and the service times from the ' +
              'church’s calendar',
          },
        }),
      ],
    },
  ],
}
