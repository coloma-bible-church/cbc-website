import type { GlobalConfig, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { rowLabel } from '@/components/RowLabel/config'
import { isSiteLink, siteLink } from '@/fields/siteLink'
import { pdfFile } from '@/fields/pdfFile'
import { photo } from '@/fields/photo'
import { heroPhoto, metaTab, pageGlobalBase } from '@/utilities/pageGlobal'
import { ABOUT_DEFAULTS, ABOUT_DESCRIPTION } from './defaults'
import { SERVICE_PICKER_HELP, SERVICES_TAB_DESCRIPTION } from './servicePicker'
import { followCalendarServices } from './servicePickerChecks'

const ADDRESS_ERROR = 'Start with https://, like https://example.org/constitution.'

/** Turns down an address that isn't another website's, over https */
export const validateConstitutionUrl: TextFieldSingleValidation = (value, options) => {
  if (value && !(isSiteLink(value) && /^https:\/\//i.test(value.trim()))) return ADDRESS_ERROR
  return text(value, options)
}

/**
 * What the About page says, and its photos, in tabs in the order the page shows them. The design
 * is a fixed page, so editors fill in words and choose photos. The services' names, days and times
 * come from the church's Google Calendar; the church's address and phone number at the bottom of
 * the page come from Site settings.
 */
export const AboutPage: GlobalConfig = {
  ...pageGlobalBase(
    'about-page',
    '/about',
    'What the About page says, with its photos. The services’ names, days and times come from ' +
      'the church’s Google Calendar. The church’s address and phone number at the bottom of the ' +
      'page come from Site settings.',
  ),
  label: 'About page',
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
            heroPhoto(),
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
                  admin: {
                    description:
                      'The words in the navy band, beside the big WHY. They also appear in the navy band on ' +
                      'the home page. A blank line starts a new paragraph.',
                  },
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
                  admin: {
                    description:
                      'The words in the orange band, beside the big WHO. A blank line starts a ' +
                      'new paragraph.',
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'Services',
          description: SERVICES_TAB_DESCRIPTION,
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
              // Each row stores its service as the calendar has it now, on every save
              hooks: { beforeChange: [followCalendarServices] },
              admin: {
                description: 'Drag a row to move it.',
                components: {
                  RowLabel: '@/AboutPage/CalendarServiceAdmin#CalendarServiceRowLabel',
                },
              },
              fields: [
                {
                  // The weekly service on the church's Google Calendar the row is about, as it was
                  // when picked: its title, day of the week and time, as serviceKey
                  // (src/events/weekly.ts) writes them. The page looks it up among the calendar's
                  // services as they are now (./serviceRows), and shows its title, day and time
                  // from there. The migration 20261219_204445_about_services_from_calendar filled
                  // it in for rows saved before it, from their Site settings service.
                  name: 'calendarService',
                  type: 'text',
                  label: 'Service',
                  // Not required: a row with no service, or one the calendar no longer has, is
                  // left out of the pages, and the picker warns of it (./servicePicker)
                  admin: {
                    description: SERVICE_PICKER_HELP,
                    components: {
                      Field: '@/AboutPage/CalendarServiceAdmin#CalendarServiceField',
                      // Versions name the service, not its key
                      Diff: '@/AboutPage/CalendarServiceAdmin#CalendarServiceDiff',
                    },
                  },
                },
                {
                  // The id of a row of Site settings' services, which keeps it through a rename
                  // (./siteServices). No longer needed: the row's service is calendarService now.
                  // The build before this one reads the column, so it stays until a later release,
                  // hidden; the form keeps its value as it was.
                  name: 'service',
                  type: 'text',
                  label: 'Service in Site settings',
                  admin: { hidden: true },
                },
                {
                  // The row's own name, which the page showed instead of its service's. The page
                  // shows the calendar's title now, so it's hidden, and goes with `service`.
                  // Rows saved while it was required had names; the migration
                  // 20261219_132856_about_service_names emptied those that matched their service's
                  name: 'name',
                  type: 'text',
                  label: 'Name on the About page',
                  maxLength: 80,
                  admin: {
                    hidden: true,
                    description:
                      'Optional. Leave empty to use the service’s name in Site settings.',
                  },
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
                    components: { RowLabel: rowLabel({ from: 'text', noun: 'Line' }) },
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
                    'Optional. About 2 wide by 1 tall looks best. Leave empty to use the ' +
                    'built-in photo.',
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
              // At least one: required, as minRows alone lets an empty list through
              required: true,
              minRows: 1,
              maxRows: 12,
              defaultValue: ABOUT_DEFAULTS.beliefs.articles,
              admin: {
                description: 'Each opens when someone clicks its title. Drag a section to move it.',
                components: { RowLabel: rowLabel({ from: 'title', noun: 'Section' }) },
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
                'Optional. Upload the constitution as a PDF (or choose one already in Media). If ' +
                'there’s a PDF here, the buttons open it.',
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
                  'Optional. Used only if there’s no PDF above. Another website starts with ' +
                  'https://. With neither, the buttons disappear.',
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
        metaTab({ pageName: 'About page', fallback: ABOUT_DESCRIPTION }),
      ],
    },
  ],
}
