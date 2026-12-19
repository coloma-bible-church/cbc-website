import type { GlobalConfig, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { editorsOf, hiddenUnlessReader, publishedOrReadersOf, readersOf } from '@/access/byRole'
import { isSiteLink, siteLink } from '@/fields/siteLink'
import { pdfFile } from '@/fields/pdfFile'
import { photo } from '@/fields/photo'
import { previewPath } from '@/utilities/generatePreviewPath'
import { noteDraftSave, PAGE_VERSIONS, revalidatePageGlobal } from '@/utilities/pageGlobal'
import { ABOUT_DEFAULTS } from './defaults'
import { validateService } from './siteServices'

const preview = () => previewPath('/about')

const ADDRESS_ERROR = 'Start with https://, like https://example.org/constitution.'

/** Turns down an address that isn't another website's, over https */
export const validateConstitutionUrl: TextFieldSingleValidation = (value, options) => {
  if (value && !(isSiteLink(value) && /^https:\/\//i.test(value.trim()))) return ADDRESS_ERROR
  return text(value, options)
}

/**
 * What the About page says, and its photos, in tabs in the order the page shows them. The design
 * is a fixed page, so editors fill in words and choose photos. The services' days and times, and
 * the church's address and phone number at the bottom of the page, come from Site settings.
 */
export const AboutPage: GlobalConfig = {
  slug: 'about-page',
  label: 'About page',
  admin: {
    hidden: hiddenUnlessReader('about-page'),
    description:
      'What the About page says, with its photos. The services’ days and times, and the ' +
      'church’s address and phone number at the bottom of the page, come from Site settings. ' +
      'To go back to an older version, restore one marked Previously Published. Restoring a ' +
      'Draft or Autosave takes the page off the site until you publish again.',
    livePreview: { url: preview },
    preview,
  },
  access: {
    read: publishedOrReadersOf('about-page'),
    readVersions: readersOf('about-page'),
    update: editorsOf('about-page'),
  },
  versions: PAGE_VERSIONS,
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          name: 'hero',
          label: 'Top of the page',
          description:
            'The big photo and heading at the top. The button below the heading takes people to ' +
            'the constitution (see the Constitution tab).',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 60,
              defaultValue: ABOUT_DEFAULTS.hero.heading,
              admin: { description: 'A few words in large type over the photo.' },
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
          label: 'Why and who',
          description:
            'The two short statements in the navy and orange bands: why the church exists, and ' +
            'who it is.',
          fields: [
            {
              name: 'why',
              type: 'group',
              label: 'Why',
              admin: { hideGutter: true },
              fields: [
                {
                  name: 'text',
                  type: 'textarea',
                  label: 'Why we exist',
                  required: true,
                  maxLength: 300,
                  defaultValue: ABOUT_DEFAULTS.why.text,
                  admin: { description: 'The words in the navy band, beside the big WHY.' },
                },
              ],
            },
            {
              name: 'who',
              type: 'group',
              label: 'Who',
              admin: { hideGutter: true },
              fields: [
                {
                  name: 'text',
                  type: 'textarea',
                  label: 'Who we are',
                  required: true,
                  maxLength: 200,
                  defaultValue: ABOUT_DEFAULTS.who.text,
                  admin: { description: 'The words in the orange band, beside the big WHO.' },
                },
              ],
            },
          ],
        },
        {
          label: 'Services',
          description:
            'One row for each regular service, with a photo. People see them in this order. Each ' +
            'row picks one of the services in Site settings, and the page shows that service’s ' +
            'day and time, so a time is only ever changed in Site settings.',
          fields: [
            {
              name: 'services',
              type: 'array',
              label: 'Services',
              labels: { singular: 'Service', plural: 'Services' },
              required: true,
              minRows: 1,
              maxRows: 6,
              defaultValue: ABOUT_DEFAULTS.services,
              admin: {
                description: 'Drag a row to move it.',
                components: { RowLabel: '@/AboutPage/SiteServiceAdmin#SiteServiceRowLabel' },
              },
              fields: [
                {
                  name: 'name',
                  type: 'text',
                  label: 'Name',
                  required: true,
                  maxLength: 80,
                },
                {
                  // The id of a row of Site settings' services, which keeps it through a rename
                  // (./siteServices)
                  name: 'service',
                  type: 'text',
                  label: 'Service in Site settings',
                  required: true,
                  validate: validateService,
                  admin: {
                    components: {
                      Field: '@/AboutPage/SiteServiceAdmin#SiteServiceField',
                      // Versions compare the services by name, not by id
                      Diff: '@/AboutPage/SiteServiceAdmin#SiteServiceDiff',
                    },
                  },
                },
                {
                  // No longer read or shown: the time comes from Site settings. A later release
                  // drops its column, once no live build reads it.
                  name: 'time',
                  type: 'text',
                  admin: { hidden: true },
                },
                {
                  name: 'lines',
                  type: 'array',
                  label: 'What to say about it',
                  labels: { singular: 'Line', plural: 'Lines' },
                  required: true,
                  minRows: 1,
                  maxRows: 3,
                  admin: {
                    description:
                      'One short sentence is shown as a paragraph. Two or three are shown as a ' +
                      'list. Fewer is better.',
                    components: { RowLabel: '@/AboutPage/RowLabel#LineRowLabel' },
                  },
                  fields: [
                    {
                      name: 'text',
                      type: 'text',
                      label: 'Line',
                      required: true,
                      maxLength: 140,
                    },
                  ],
                },
                photo({
                  name: 'photo',
                  label: 'Photo',
                  description:
                    'About 2 wide by 1 tall looks best. Leave empty to use the built-in photo.',
                }),
              ],
            },
          ],
        },
        {
          name: 'beliefs',
          label: 'What we believe',
          description:
            'A short summary, and the longer statement in sections that open when someone ' +
            'clicks them.',
          fields: [
            {
              name: 'summary',
              type: 'textarea',
              label: 'Summary',
              required: true,
              maxLength: 450,
              defaultValue: ABOUT_DEFAULTS.beliefs.summary,
              admin: {
                description:
                  'About three sentences, in plain words. It appears first, above the sections.',
              },
            },
            {
              name: 'articles',
              type: 'array',
              label: 'Sections',
              labels: { singular: 'Section', plural: 'Sections' },
              minRows: 1,
              maxRows: 12,
              defaultValue: ABOUT_DEFAULTS.beliefs.articles,
              admin: {
                description: 'Each opens when someone clicks its title. Drag a section to move it.',
                components: { RowLabel: '@/AboutPage/RowLabel#ArticleRowLabel' },
              },
              fields: [
                {
                  name: 'title',
                  type: 'text',
                  label: 'Title',
                  required: true,
                  maxLength: 80,
                },
                {
                  name: 'text',
                  type: 'textarea',
                  label: 'Text',
                  required: true,
                  maxLength: 8000,
                  admin: { description: 'A blank line starts a new paragraph.' },
                },
              ],
            },
            pdfFile({
              name: 'fullStatement',
              label: 'A PDF of the whole statement',
              description: 'Optional. If you add one, a link to it appears under the sections.',
            }),
          ],
        },
        {
          name: 'constitution',
          label: 'Constitution',
          description:
            'Where the “Read Our Constitution” buttons go. Upload a PDF, or paste the address of ' +
            'a document.',
          fields: [
            {
              name: 'label',
              type: 'text',
              label: 'Words on the buttons',
              required: true,
              maxLength: 40,
              defaultValue: ABOUT_DEFAULTS.constitution.label,
            },
            pdfFile({
              name: 'file',
              label: 'PDF',
              description:
                'Upload the constitution as a PDF (or choose one already in Media). If there’s a PDF here, the buttons open it.',
            }),
            {
              name: 'url',
              type: 'text',
              label: 'Or the address of a document',
              defaultValue: ABOUT_DEFAULTS.constitution.url,
              validate: validateConstitutionUrl,
              hooks: {
                beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim() : value)],
              },
              admin: {
                description:
                  'Used only if there’s no PDF above. Another website starts with https://. ' +
                  'With neither, the buttons disappear.',
              },
            },
          ],
        },
        {
          name: 'cta',
          label: 'Invitation',
          description: 'The navy band at the bottom, with a heading and one button.',
          fields: [
            {
              name: 'heading',
              type: 'text',
              label: 'Heading',
              required: true,
              maxLength: 60,
              defaultValue: ABOUT_DEFAULTS.cta.heading,
            },
            siteLink({
              name: 'button',
              label: 'Button',
              defaultValue: ABOUT_DEFAULTS.cta.button,
            }),
          ],
        },
        {
          name: 'meta',
          label: 'Search engines and sharing',
          description: 'What search results and shared links show for the About page.',
          fields: [
            {
              name: 'description',
              type: 'textarea',
              label: 'Description',
              maxLength: 160,
              admin: {
                description:
                  'What search results show under the page title. Leave empty to use a standard ' +
                  'sentence.',
              },
            },
            photo({
              name: 'image',
              label: 'Picture for shared links',
              description:
                'Shown when someone shares the About page. Leave empty to use the site’s usual ' +
                'picture.',
            }),
          ],
        },
      ],
    },
  ],
  hooks: {
    beforeOperation: [noteDraftSave],
    afterChange: [revalidatePageGlobal('/about')],
  },
}
