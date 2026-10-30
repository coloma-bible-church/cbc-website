'use client'
import { type RowLabelProps, useRowLabel } from '@payloadcms/ui'
import React from 'react'

/**
 * Names a row of the bulletin editor after what it holds ("Morning Worship", "Hymn #53"), so
 * collapsed rows can be told apart. `field` is the row's field to show; `fallback` names a row
 * that hasn't been filled in yet.
 */
export const RowLabel: React.FC<RowLabelProps & { field: string; fallback: string }> = ({
  field,
  fallback,
}) => {
  const { data, rowNumber } = useRowLabel<Record<string, unknown> | undefined>()
  const value = data?.[field]
  return (
    <div>
      {typeof value === 'string' && value.trim()
        ? value.trim()
        : `${fallback} ${(rowNumber ?? 0) + 1}`}
    </div>
  )
}
