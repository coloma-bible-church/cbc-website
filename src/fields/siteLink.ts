import type { Field, GroupField, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

/** The words on a button: short enough to fit on one line on a phone */
export const SITE_LINK_LABEL_MAX = 24

const LINK_ERROR =
  'Start with / for a page on this website (like /about), or https:// for another website.'

/**
 * Whether an address is one a button can go to: a page on this website (/about, /about#services),
 * another website over https, an email address (mailto:) or a phone number (tel:). Never with a
 * space, and never //, which browsers read as another website.
 */
export function isSiteLink(value?: string | null): boolean {
  const url = (value ?? '').trim()
  if (!url || /\s/.test(url)) return false
  if (url.startsWith('/')) return !url.startsWith('//') && !url.startsWith('/\\')
  return /^https:\/\/[^/?#]+\.[^/?#]+/i.test(url) || /^(mailto|tel):.+/i.test(url)
}

/** Turns down an address that isn't a page on this website or another https website */
export const validateSiteLink: TextFieldSingleValidation = (value, options) => {
  if (value && !isSiteLink(value)) return LINK_ERROR
  return text(value, options)
}

/**
 * A button's two fields, side by side: its words and where it goes. Both required. For an array
 * of buttons, whose rows are these fields; siteLink is one button on its own.
 */
export function siteLinkFields(defaultValue?: { label?: string; url?: string }): Field[] {
  return [
    {
      type: 'row',
      fields: [
        {
          name: 'label',
          type: 'text',
          label: 'Words on the button',
          required: true,
          maxLength: SITE_LINK_LABEL_MAX,
          defaultValue: defaultValue?.label,
          admin: { width: '40%' },
        },
        {
          name: 'url',
          type: 'text',
          label: 'Goes to',
          required: true,
          defaultValue: defaultValue?.url,
          validate: validateSiteLink,
          hooks: {
            // " /about " is kept as "/about"
            beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim() : value)],
          },
          admin: {
            width: '60%',
            description:
              'A page on this website starts with /, like /about. Another website starts with https://.',
          },
        },
      ],
    },
  ]
}

/** One button: a group of its words and where it goes */
export function siteLink({
  name,
  label,
  description,
  defaultValue,
}: {
  name: string
  label: string
  description?: string
  defaultValue?: { label?: string; url?: string }
}): GroupField {
  return {
    name,
    type: 'group',
    label,
    admin: { description, hideGutter: true },
    fields: siteLinkFields(defaultValue),
  }
}

/**
 * A link in the header's menu or the footer: its words, where it goes, and whether it opens in a
 * new tab. Named link, as the template's link field was, so its columns stay as they were.
 */
export function navLink(): GroupField {
  return {
    name: 'link',
    type: 'group',
    label: false,
    admin: { hideGutter: true },
    fields: [
      {
        type: 'row',
        fields: [
          {
            name: 'label',
            type: 'text',
            label: 'Words on the link',
            required: true,
            admin: { width: '40%' },
          },
          {
            name: 'url',
            type: 'text',
            label: 'Goes to',
            required: true,
            validate: validateSiteLink,
            hooks: {
              beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim() : value)],
            },
            admin: {
              width: '60%',
              description:
                'A page on this website starts with /, like /about. Another website starts with https://.',
            },
          },
        ],
      },
      {
        name: 'newTab',
        type: 'checkbox',
        label: 'Open in a new tab',
      },
    ],
  }
}
