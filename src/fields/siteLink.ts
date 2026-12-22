import type {
  CheckboxField,
  Field,
  GroupField,
  TextField,
  TextFieldSingleValidation,
} from 'payload'
import { text } from 'payload/shared'

import { BUILT_IN_PAGE_SLUGS } from '../utilities/builtInPages'
import { decodeSlug } from '../utilities/decodeSlug'

/** The words on a button: short enough to fit on one line on a phone */
export const SITE_LINK_LABEL_MAX = 24

/** The words on a menu link: the menu's links share one line, so each is a word or two */
export const NAV_LINK_LABEL_MAX = 20

/** What a link's words are called, in the menu and in rich text */
export const LINK_WORDS_LABEL = 'Words on the link'

/** Every kind of address "Goes to" takes, as its help lists them */
const GOES_TO_HELP =
  '/about for a page on this website, https://… for another website, mailto:… for an email ' +
  'address or tel:… for a phone number.'

/** What "Goes to" says when it turns an address down: the kinds its help lists, in its words */
export const LINK_ERROR =
  'Start with / for a page on this website (like /about), https:// for another website, ' +
  'mailto: for an email address or tel: for a phone number.'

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

/** Turns down an address that isn't one isSiteLink takes, saying which ones it does */
export const validateSiteLink: TextFieldSingleValidation = (value, options) => {
  if (value && !isSiteLink(value)) return LINK_ERROR
  return text(value, options)
}

/**
 * The page in Pages an address on this website names, by its slug ("/missions#trips" names
 * "missions"), or undefined when it names none: another website, the home page, one of the site's
 * own pages, a file (/podcast.xml) or an address more than one part long.
 */
export function linkedPageSlug(value?: string | null): string | undefined {
  const url = (value ?? '').trim()
  if (!isSiteLink(url)) return undefined
  const part = /^\/([^/?#]+)\/?(?=[?#]|$)/.exec(url)?.[1]
  const slug = part === undefined ? null : decodeSlug(part)
  if (!slug || slug.includes('.')) return undefined
  return (BUILT_IN_PAGE_SLUGS as readonly string[]).includes(slug) ? undefined : slug
}

/** What "Goes to" says when there's no published page in Pages at the address */
export const missingPageWarning = (slug: string): string =>
  `There’s no published page at /${slug}, so this link would show “Page not found”. ` +
  'Publish the page first, or check the address.'

/** A text field that holds one value, as an address does */
type SingleTextField = Extract<TextField, { hasMany?: false }>

/**
 * Where a button or a link goes, as one field wherever an editor types it: a button's "Goes to", a
 * menu link's, and a link's in rich text (src/fields/defaultLexical.ts). Required, and checked by
 * validateSiteLink. It warns, without refusing, when there's no published page at the address
 * (MissingPageWarning in src/fields/FieldWarning.tsx).
 */
export function goesToField({
  defaultValue,
  width,
}: { defaultValue?: string; width?: string } = {}): SingleTextField {
  return {
    name: 'url',
    type: 'text',
    label: 'Goes to',
    required: true,
    defaultValue,
    validate: validateSiteLink,
    hooks: {
      // " /about " is kept as "/about"
      beforeValidate: [({ value }) => (typeof value === 'string' ? value.trim() : value)],
    },
    admin: {
      ...(width ? { width } : {}),
      description: GOES_TO_HELP,
      components: { afterInput: ['@/fields/FieldWarning#MissingPageWarning'] },
    },
  }
}

/** Whether a link opens in a new tab: a menu link's, or one in rich text */
export function newTabField(): CheckboxField {
  return { name: 'newTab', type: 'checkbox', label: 'Open in a new tab' }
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
        goesToField({ defaultValue: defaultValue?.url, width: '60%' }),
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
            label: LINK_WORDS_LABEL,
            required: true,
            maxLength: NAV_LINK_LABEL_MAX,
            admin: { width: '40%' },
          },
          goesToField({ width: '60%' }),
        ],
      },
      newTabField(),
    ],
  }
}
