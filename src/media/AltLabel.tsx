'use client'

import { FieldLabel, useFormFields } from '@payloadcms/ui'
import type { TextFieldLabelClientComponent } from 'payload'
import React from 'react'

import { altMarkedNeeded } from './altText'

/**
 * Media's Alt text label. A photo can't be saved without alt text, but a PDF can, so the field
 * isn't `required` (which would ask a PDF for it too) and Payload wouldn't mark it: this adds the
 * asterisk every required field has while the file is a photo, or none is chosen yet. In the
 * Media list's column heading, which has no form (and no `path`), it's the plain label.
 */
export const AltLabel: TextFieldLabelClientComponent = ({ field, path }) => {
  const needed = useFormFields(([fields]) =>
    altMarkedNeeded(fields.file?.value, fields.mimeType?.value),
  )
  if (!path) return <FieldLabel hideLocale label={field?.label} unstyled />
  return (
    <FieldLabel label={field?.label} localized={field?.localized} path={path} required={needed} />
  )
}
