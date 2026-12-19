import type { GlobalConfig, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { DEFAULT_ADDRESS, DEFAULT_EMAIL, DEFAULT_PHONE, phoneDigits } from './format'
import { revalidateSiteSettings } from './hooks/revalidateSiteSettings'
import { adminsFieldLevel } from '../access/admins'
import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { DEFAULT_MESSAGE_RECIPIENT } from '../messages/email'
import { MENU_GROUPS } from '../utilities/adminMenu'

export const validatePhone: TextFieldSingleValidation = (value, options) => {
  if (value && !phoneDigits(value)) {
    return 'Enter the phone number with its area code, like (269) 468-3411.'
  }
  return text(value, options)
}

export const validateState: TextFieldSingleValidation = (value, options) => {
  if (value && !/^[A-Za-z]{2}$/.test(value.trim())) {
    return 'Enter the state’s two letters, like MI.'
  }
  return text(value, options)
}

export const validateZip: TextFieldSingleValidation = (value, options) => {
  if (value && !/^\d{5}(-\d{4})?$/.test(value.trim())) {
    return 'Enter the five-digit ZIP code, like 49038.'
  }
  return text(value, options)
}

/**
 * Facts about the church that appear in more than one place on the site, so they're changed once:
 * the address, the phone number and the email address. A new site starts with today's (from
 * https://www.colomabible.org); editors change them in the admin. The service times come from the
 * church's Google Calendar instead (src/google/weeklyServices.ts). Its old service times' table
 * stays in the database for the build before this one, which reads it, until a later release
 * drops it (src/migrations/20261219_221957_retire_site_service_times.ts).
 */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Site settings',
  admin: {
    hidden: hiddenUnlessReader('site-settings'),
    group: MENU_GROUPS.website,
    // Site settings has no drafts: a save is live at once
    description:
      'The church’s address, phone number and email address, which the footer on every page and ' +
      'the Contact page show. Service times aren’t here: they come from the church’s Google ' +
      'Calendar (see About page > Services). Saving changes the website at once.',
  },
  access: {
    read: () => true,
    update: editorsOf('site-settings'),
  },
  fields: [
    {
      name: 'address',
      type: 'group',
      label: 'Address',
      admin: {
        description:
          'Where the church meets. It’s at the bottom of every page, with a link to directions. ' +
          'The maps don’t move with it: if the church moves, ask the webmaster to remake them.',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'street',
              type: 'text',
              label: 'Street',
              required: true,
              defaultValue: DEFAULT_ADDRESS.street,
              admin: { width: '40%' },
            },
            {
              name: 'city',
              type: 'text',
              label: 'Town',
              required: true,
              defaultValue: DEFAULT_ADDRESS.city,
              admin: { width: '25%' },
            },
            {
              name: 'state',
              type: 'text',
              label: 'State',
              required: true,
              defaultValue: DEFAULT_ADDRESS.state,
              validate: validateState,
              hooks: {
                // "mi " is kept as "MI"
                beforeValidate: [
                  ({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value),
                ],
              },
              admin: { width: '15%' },
            },
            {
              name: 'zip',
              type: 'text',
              label: 'ZIP code',
              required: true,
              defaultValue: DEFAULT_ADDRESS.zip,
              validate: validateZip,
              admin: { width: '20%' },
            },
          ],
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'phone',
          type: 'text',
          label: 'Phone number',
          defaultValue: DEFAULT_PHONE,
          validate: validatePhone,
          admin: {
            description:
              'Optional. Shown as you write it. On a phone, tapping it calls the church.',
            width: '50%',
          },
        },
        {
          name: 'email',
          type: 'email',
          label: 'Email address',
          defaultValue: DEFAULT_EMAIL,
          admin: {
            description: 'Optional. Where visitors can write to the church.',
            width: '50%',
          },
        },
      ],
    },
    {
      // Only admins see or change it: it decides who receives what visitors write, and the
      // public's copy of Site settings must not show it
      name: 'contactFormRecipient',
      type: 'email',
      label: 'Contact form messages go to',
      defaultValue: DEFAULT_MESSAGE_RECIPIENT,
      access: { read: adminsFieldLevel, update: adminsFieldLevel },
      admin: {
        description:
          'Optional. The one email address that each message sent from the Contact page’s ' +
          `form is emailed to. Leave empty to use ${DEFAULT_MESSAGE_RECIPIENT}. Every message ` +
          'is also kept under Messages. Only admins see this.',
      },
    },
  ],
  hooks: {
    afterChange: [revalidateSiteSettings],
  },
}
