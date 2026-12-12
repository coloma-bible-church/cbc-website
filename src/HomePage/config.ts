import type { Access, GlobalConfig } from 'payload'

import { photo } from '@/fields/photo'
import { siteLink, siteLinkFields } from '@/fields/siteLink'
import { previewPath } from '@/utilities/generatePreviewPath'
import { HOME_DEFAULTS } from './defaults'
import { noteDraftSave, revalidateHomePage } from './hooks/revalidateHomePage'

/**
 * Signed-in people read drafts too; everyone else only what's published. Without the query,
 * anyone could read an unpublished draft by asking for it (?draft=true): Payload hands over the
 * latest draft to whoever its read access lets in.
 */
const publishedOrSignedIn: Access = ({ req }) =>
  req.user ? true : { _status: { equals: 'published' } }

const preview = () => previewPath('/')

/**
 * What the home page says, and its photos, in tabs in the order the page shows them. The design
 * is a fixed page, so editors fill in words and choose photos; they can't remove, add or reorder
 * its sections. The bulletin, the newest sermon and the newest hymns come from their own
 * collections, and the service times from Site settings.
 */
export const HomePage: GlobalConfig = {
  slug: 'home-page',
  label: 'Home page',
  admin: {
    description:
      'What the home page says, and its photos. The service times come from Site settings. The ' +
      'bulletin, the newest sermon and the newest hymns appear by themselves.',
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
          description:
            'The big photo at the top, with the heading and buttons. The service times beside ' +
            'them come from Site settings.',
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
            photo({
              name: 'photo',
              label: 'Photo',
              description:
                'A wide photo, at least 2000 pixels across. It’s darkened with navy so the words ' +
                'stand out. Leave empty to use the built-in photo.',
            }),
            {
              name: 'buttons',
              type: 'array',
              label: 'Buttons',
              labels: { singular: 'Button', plural: 'Buttons' },
              maxRows: 2,
              defaultValue: HOME_DEFAULTS.hero.buttons,
              admin: {
                description: 'Up to two, under the heading. Drag a button to move it.',
                components: { RowLabel: '@/HomePage/RowLabel#ButtonRowLabel' },
              },
              fields: siteLinkFields(),
            },
          ],
        },
        {
          label: 'Mission',
          fields: [
            {
              name: 'mission',
              type: 'textarea',
              label: 'Mission statement',
              required: true,
              maxLength: 300,
              defaultValue: HOME_DEFAULTS.mission,
              admin: { description: 'The words in the navy band under the photo.' },
            },
          ],
        },
        {
          name: 'whatToExpect',
          label: 'What to expect',
          description: 'A photo beside a heading, a few words, a short list and a button.',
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
                components: { RowLabel: '@/HomePage/RowLabel#ListItemRowLabel' },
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
                'Shown beside the words on a computer, and above them, cropped wide, on a phone. ' +
                'In Media, set the photo’s focal point so the important part stays in view. ' +
                'Leave empty to use the built-in photo.',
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
                'Up to four photos in a row under the band. Photos about 4 wide by 3 tall look ' +
                'best. Leave empty to use the built-in photos.',
            }),
          ],
        },
        {
          name: 'panels',
          label: 'Bulletin, sermon and hymns',
          description:
            'The three colored boxes near the bottom. What’s in them appears by itself: the ' +
            'newest bulletin (saved from the Google Doc every Sunday at 10:30 am), the newest ' +
            'published sermon that has a recording, and the three newest hymns in Hymns.',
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
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for the home page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'What search results and shared links show under the church’s name. Leave ' +
                  'empty to use one made from the address and service times in Site settings.',
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Shown when someone shares the home page. Leave empty to use the site’s usual ' +
                'picture.',
            }),
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [noteDraftSave],
    afterChange: [revalidateHomePage],
  },
}
