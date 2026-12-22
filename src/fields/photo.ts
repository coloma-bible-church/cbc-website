import type { UploadField, Where } from 'payload'

/** Ends every photo field's description: where the words for people who can't see it come from */
export const PHOTO_ALT_NOTE =
  'Its description for people who can’t see it is the photo’s Alt text in Media.'

/** Ends the help of every photo field the site shows cropped: where its focal point is set */
export const PHOTO_FOCAL_NOTE =
  'The site keeps the photo’s focal point in view; set it in Media under Edit Image.'

/**
 * Takes the place of both sentences above on a cropped photo that someone with only the Sermons
 * role can add: they can upload to Media, but not open it afterward
 */
export const PHOTO_UPLOAD_NOTE =
  'Set its Alt text (its description for people who can’t see it) and focal point as you ' +
  'upload it. To change them later, use Media, which needs the Pages role.'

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
  sermonsRole,
}: {
  name: string
  label: string
  description: string
  /** The site shows the photo cropped, so its help ends with PHOTO_FOCAL_NOTE */
  cropped?: boolean
  hasMany?: boolean
  maxRows?: number
  required?: boolean
  /** The Sermons role fills it in too, so its help ends with PHOTO_UPLOAD_NOTE instead */
  sermonsRole?: boolean
}): UploadField {
  const notes = sermonsRole
    ? PHOTO_UPLOAD_NOTE
    : `${PHOTO_ALT_NOTE}${cropped ? ` ${PHOTO_FOCAL_NOTE}` : ''}`
  const admin = { description: `${description} ${notes}` }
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
