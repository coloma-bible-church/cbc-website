'use client'
import { DefaultCell } from '@payloadcms/ui'
import type { DefaultCellComponentProps, TextFieldClient } from 'payload'
import React from 'react'

import { fieldList } from './fieldList'

/**
 * The Activity list's Changed fields column, written as the dashboard's Recent activity writes it:
 * "title, passages", not Payload's ["title","passages"]. Payload's own cell does the rest, such as
 * the note when no field changed.
 */
export function ChangedFieldsCell(props: DefaultCellComponentProps<TextFieldClient>) {
  const { cellData } = props
  const names = Array.isArray(cellData) ? cellData.filter((name) => typeof name === 'string') : []
  return <DefaultCell {...props} cellData={fieldList(names) || undefined} />
}
