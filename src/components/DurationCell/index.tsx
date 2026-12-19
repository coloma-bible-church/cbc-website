'use client'
import { DefaultCell } from '@payloadcms/ui'
import type { DefaultCellComponentProps, NumberFieldClient } from 'payload'
import React from 'react'

import { clock } from '@/components/Sermons/progress'

/**
 * A length stored in seconds, as the site's player shows one: "45:10", "1:02:05". Payload's own
 * cell does the rest: the link to the document, and the note when there's no length yet.
 */
export function DurationCell(props: DefaultCellComponentProps<NumberFieldClient>) {
  const { cellData } = props
  return (
    <DefaultCell
      {...props}
      cellData={typeof cellData === 'number' ? clock(cellData) : (cellData ?? undefined)}
    />
  )
}
