'use client'
import { useConfig, useDocumentInfo } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

/**
 * A link from a recording to the sermons that use it, drafts included: the sermons list, filtered
 * to this recording. Shows nothing for a recording not yet saved.
 */
export function SermonsUsingRecording() {
  const { id } = useDocumentInfo()
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig()
  if (id == null) return null
  const query = new URLSearchParams({ 'where[audio][equals]': String(id) })
  return (
    <div className="field-type">
      <a href={formatAdminURL({ adminRoute, path: `/collections/sermons?${query}` })}>
        Sermons that use this recording
      </a>
    </div>
  )
}
