import type { Field, RowField } from 'payload'

/**
 * The slug field as editors see it, worded the same wherever a document has a web address of its
 * own: labeled Address, with the address it gives and how the site makes it. Pass it to
 * slugField as `overrides`. Payload's own slug component leaves the help out, so AddressField
 * shows it under the field.
 */
export function addressSlug({
  whose,
  example,
  madeFrom,
}: {
  /** Whose address it is: "the sermon’s" */
  whose: string
  /** A typical end of the address, and the whole address it gives */
  example: { slug: string; path: string }
  /** How the site makes it, as a sentence */
  madeFrom: string
}): (row: RowField) => RowField {
  const description =
    `The end of ${whose} web address: “${example.slug}” puts it at ${example.path}. ` +
    `${madeFrom} Changing it later breaks links to the old address.`
  const asAddress = (field: Field): Field => {
    if (field.type !== 'text' || field.name !== 'slug') return field
    const Field = field.admin?.components?.Field
    return {
      ...field,
      label: 'Address',
      admin: {
        ...field.admin,
        description,
        components: {
          ...field.admin?.components,
          Field: {
            ...(typeof Field === 'object' && Field ? Field : {}),
            path: '@/fields/AddressField#AddressField',
          },
        },
      },
    }
  }
  return (row) => ({ ...row, fields: row.fields.map(asAddress) })
}
