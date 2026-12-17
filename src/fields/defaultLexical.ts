import type { Field, TextFieldSingleValidation } from 'payload'
import {
  BoldFeature,
  ItalicFeature,
  LinkFeature,
  ParagraphFeature,
  lexicalEditor,
  UnderlineFeature,
} from '@payloadcms/richtext-lexical'

// Any address, even one Payload's own check would turn down: links already in sermon outlines
// came from the old site as they were
const url: Field = {
  name: 'url',
  type: 'text',
  label: ({ t }) => t('fields:enterURL'),
  required: true,
  validate: ((value) => (value ? true : 'URL is required')) as TextFieldSingleValidation,
}

/**
 * Every rich text field's editor: paragraphs, bold, italic, underline and links. A link is an
 * address an editor types (/about, https://…), as a button's is, never a document picked from a
 * list, which would break once that document was unpublished.
 */
export const defaultLexical = lexicalEditor({
  features: [
    ParagraphFeature(),
    UnderlineFeature(),
    BoldFeature(),
    ItalicFeature(),
    LinkFeature({
      enabledCollections: [],
      fields: ({ defaultFields }) =>
        defaultFields.map((field) => {
          if (!('name' in field)) return field
          if (field.name === 'url') return url
          // Its only choice is an address: nothing to choose
          if (field.name === 'linkType' && field.type === 'radio') {
            return { ...field, admin: { ...field.admin, hidden: true } }
          }
          return field
        }),
    }),
  ],
})
