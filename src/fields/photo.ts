import type { UploadField } from 'payload'

/** Ends every photo field's description: where the words for people who can't see it come from */
export const PHOTO_ALT_NOTE =
  'Its description for people who can’t see it is the photo’s Alt text in Media.'

/**
 * A photo from Media: images only, so an editor can't pick a PDF. With `hasMany`, several, up to
 * `maxRows`.
 */
export function photo({
  name,
  label,
  description,
  hasMany,
  maxRows,
}: {
  name: string
  label: string
  description: string
  hasMany?: boolean
  maxRows?: number
}): UploadField {
  const admin = { description: `${description} ${PHOTO_ALT_NOTE}` }
  const filterOptions = { mimeType: { contains: 'image' } }
  return hasMany
    ? { name, label, type: 'upload', relationTo: 'media', hasMany, maxRows, filterOptions, admin }
    : { name, label, type: 'upload', relationTo: 'media', filterOptions, admin }
}
