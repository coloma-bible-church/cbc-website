import type { UploadField, Where } from 'payload'

/** Ends every photo field's description: where the words for people who can't see it come from */
export const PHOTO_ALT_NOTE =
  'Its description for people who can’t see it is the photo’s Alt text in Media.'

/**
 * What a photo field offers: Media's images, never a PDF, nor a bulletin's preview, which the
 * website made for its bulletin (src/bulletins/preview/make.ts)
 */
export const PHOTO_CHOICES: Where = {
  and: [{ mimeType: { contains: 'image' } }, { bulletinPreview: { not_equals: true } }],
}

/**
 * A photo from Media: images only, so an editor can't pick a PDF or a bulletin's preview. With
 * `hasMany`, several, up to `maxRows`. Optional unless `required`.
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
  const base = {
    name,
    label,
    type: 'upload',
    relationTo: 'media',
    filterOptions: PHOTO_CHOICES,
    admin,
  } as const
  const field: UploadField = hasMany ? { ...base, hasMany, maxRows } : { ...base }
  return required ? { ...field, required } : field
}
