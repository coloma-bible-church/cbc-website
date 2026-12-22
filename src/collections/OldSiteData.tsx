'use client'
import { FieldDescription, FieldLabel, useField } from '@payloadcms/ui'
import type { JSONFieldClientProps } from 'payload'
import React from 'react'

import './OldSiteData.scss'

/**
 * One of an old site record's json fields, to read: its label, the value as indented text, and its
 * help. The text wraps, and scrolls (with the keyboard too) when it's long.
 */
export function OldSiteData({ field, path: pathFromProps }: JSONFieldClientProps) {
  const { path, value } = useField({ potentiallyStalePath: pathFromProps })
  const label = typeof field.label === 'string' ? field.label : field.name
  return (
    <div className="field-type old-site-data">
      <FieldLabel as="span" label={label} path={path} />
      <pre aria-label={label} className="old-site-data__value" role="region" tabIndex={0}>
        {value === undefined || value === null ? '' : JSON.stringify(value, null, 2)}
      </pre>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  )
}
