'use client'
import { useConfig, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { itemPath } from './actions'

/**
 * On an activity entry: a link to the item it's about, as it is now. An item deleted since opens
 * Payload's "not found" page.
 */
export function ItemLink() {
  const itemType = useFormFields(([fields]) => fields.itemType?.value)
  const docId = useFormFields(([fields]) => fields.docId?.value)
  const {
    config: {
      globals,
      routes: { admin: adminRoute },
    },
  } = useConfig()
  const path = itemPath(itemType, docId, globals)
  if (!path) return null
  return (
    <div className="field-type">
      <a href={formatAdminURL({ adminRoute, path })}>Open the item</a>
    </div>
  )
}
