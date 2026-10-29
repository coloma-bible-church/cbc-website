'use client'
import { useConfig, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import type { OldSiteRecordKind } from '@/sermons/oldSite'

/**
 * A link from an imported sermon or recording to its old-site record, which keeps everything the
 * old site had for it. Shows nothing for one that wasn't imported.
 */
export function OldSiteRecordLink({ kind }: { kind: OldSiteRecordKind }) {
  const legacyId = useFormFields(([fields]) => fields.legacyId?.value)
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig()
  if (typeof legacyId !== 'number') return null
  const query = new URLSearchParams({
    'where[and][0][kind][equals]': kind,
    'where[and][1][oldId][equals]': String(legacyId),
  })
  return (
    <div className="field-type">
      <a href={formatAdminURL({ adminRoute, path: `/collections/old-site-records?${query}` })}>
        Everything the old site had for it
      </a>
    </div>
  )
}
