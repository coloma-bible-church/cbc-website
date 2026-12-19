import {
  BoldFeature,
  ItalicFeature,
  LinkFeature,
  ParagraphFeature,
  lexicalEditor,
  UnderlineFeature,
} from '@payloadcms/richtext-lexical'
import type { RichTextFieldValidation, TextFieldSingleValidation } from 'payload'
import { richText, text } from 'payload/shared'

import { goesToField, isSiteLink, LINK_ERROR, LINK_WORDS_LABEL, newTabField } from './siteLink'

/**
 * Rich text's links, with a menu link's fields: its words, an address an editor types in the same
 * "Goes to" field as a button's, and whether it opens in a new tab. Never a document picked from a
 * list, which would break once that document was unpublished. A strict link's address is checked
 * as a button's is: Pages' Text sections use it, with validateLinks. Otherwise any address is kept,
 * even one Payload's own check would turn down, because the links already in sermon outlines came
 * from the old site as they were.
 *
 * A new link's "Goes to" opens empty, as a button's does. Payload fills it with "https://" unless
 * the field's default is some text, and "/about" typed after that would be "https:///about".
 */
export function linkFeature({ strict }: { strict: boolean }) {
  const anyAddress: TextFieldSingleValidation = (value, options) => text(value, options)
  const goesTo = goesToField({ defaultValue: '' })
  const url = strict ? goesTo : { ...goesTo, validate: anyAddress }
  return LinkFeature({
    enabledCollections: [],
    fields: ({ defaultFields }) =>
      defaultFields.map((field) => {
        if (!('name' in field)) return field
        if (field.name === 'url') return url
        if (field.name === 'text') return { ...field, label: LINK_WORDS_LABEL }
        if (field.name === 'newTab') return newTabField()
        // Its only choice is an address: nothing to choose
        if (field.name === 'linkType' && field.type === 'radio') {
          return { ...field, admin: { ...field.admin, hidden: true } }
        }
        return field
      }),
  })
}

/**
 * Every rich text field's editor: paragraphs, bold, italic, underline and links (any address; see
 * linkFeature).
 */
export const defaultLexical = lexicalEditor({
  features: [
    ParagraphFeature(),
    UnderlineFeature(),
    BoldFeature(),
    ItalicFeature(),
    linkFeature({ strict: false }),
  ],
})

type Node = {
  type?: string
  text?: string
  children?: Node[]
  fields?: { url?: string | null; linkType?: string }
}

const wordsOf = (node: Node): string =>
  (node.text ?? '') + (node.children ?? []).map(wordsOf).join('')

/** The first link, typed, pasted in or made as an address was typed, that a button couldn't be */
function firstBadLink(nodes: Node[] = []): Node | undefined {
  for (const node of nodes) {
    const isLink = node.type === 'link' || node.type === 'autolink'
    if (isLink && node.fields?.linkType !== 'internal' && !isSiteLink(node.fields?.url)) {
      return node
    }
    const inside = firstBadLink(node.children)
    if (inside) return inside
  }
  return undefined
}

/**
 * The check for rich text with strict links: Payload's own, but first a link that goes nowhere a
 * button could is named by its words, with what to write instead. A link made in its own form is
 * checked there, but one pasted in (from a Google Doc, say) or made as an address was typed
 * (http://…) never was, and Payload's own message ("link node failed to validate: The following
 * fields are invalid: url") doesn't say which link it means.
 */
export const validateLinks: RichTextFieldValidation = async (value, options) => {
  const root = (value as { root?: Node } | null | undefined)?.root
  const link = firstBadLink(root?.children)
  if (link) {
    const words = wordsOf(link).trim().replace(/\s+/g, ' ')
    const shown = words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words
    const url = link.fields?.url?.trim()
    const where = url ? `goes to “${url}”` : 'goes nowhere'
    return `The link on the words “${shown}” ${where}. ${LINK_ERROR}`
  }
  return richText(value, options)
}
