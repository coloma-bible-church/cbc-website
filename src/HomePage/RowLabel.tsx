'use client'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

/** "Button 1: Plan a Visit" for each of the hero's buttons */
export const ButtonRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ label?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.label ? `Button${number}: ${data.label}` : `Button${number}`}</div>
}

/** The point itself, for each row of "What to expect" */
export const ListItemRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ text?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.text || `Point${number}`}</div>
}
