import type { UploadField } from 'payload'

/** Ends every photo field's description: where the words for people who can't see it come from */
export const PHOTO_ALT_NOTE =
  'Its description for people who can’t see it is the photo’s Alt text in Media.'

/**
 * A photo from Media: images only, so an editor can't pick a PDF. With `hasMany`, several, up to
 * `maxRows`. Optional unless `required`.
 */
export function photo({
  name,
  label,
  description,
  hasMany,
  maxRows,
  required,
}: {
  name: string
  label: string
  description: string
  hasMany?: boolean
  maxRows?: number
  required?: boolean
}): UploadField {
  const admin = { description: `${description} ${PHOTO_ALT_NOTE}` }
  const filterOptions = { mimeType: { contains: 'image' } }
  const base = { name, label, type: 'upload', relationTo: 'media', filterOptions, admin } as const
  const field: UploadField = hasMany ? { ...base, hasMany, maxRows } : { ...base }
  return required ? { ...field, required } : field
}
