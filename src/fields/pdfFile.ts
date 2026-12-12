import type { UploadField } from 'payload'

/** A PDF from Media: PDFs only, so an editor can't pick a photo */
export function pdfFile({
  name,
  label,
  description,
}: {
  name: string
  label: string
  description: string
}): UploadField {
  return {
    name,
    label,
    type: 'upload',
    relationTo: 'media',
    filterOptions: { mimeType: { equals: 'application/pdf' } },
    admin: { description },
  }
}
