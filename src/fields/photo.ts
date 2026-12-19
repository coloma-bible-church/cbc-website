import type { UploadField, Where } from 'payload'

/** Ends every photo field's description: where the words for people who can't see it come from */
export const PHOTO_ALT_NOTE =
  'Its description for people who can’t see it is the photo’s Alt text in Media.'

/** Ends the help of every photo field the site shows cropped: where its focal point is set */
export const PHOTO_FOCAL_NOTE =
  'The site keeps the photo’s focal point in view; set it in Media under Edit Image.'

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
  cropped,
  hasMany,
  maxRows,
  required,
}: {
  name: string
  label: string
  description: string
  /** The site shows the photo cropped, so its help ends with PHOTO_FOCAL_NOTE */
  cropped?: boolean
  hasMany?: boolean
  maxRows?: number
  required?: boolean
}): UploadField {
  const admin = {
    description: `${description} ${PHOTO_ALT_NOTE}${cropped ? ` ${PHOTO_FOCAL_NOTE}` : ''}`,
  }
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
