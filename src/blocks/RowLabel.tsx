'use client'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

/** The row's heading, for each of a Photo rows section's rows */
export const HeadingRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ heading?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.heading || `Row${number}`}</div>
}

/** The question itself, for each of a Questions and answers section's questions */
export const QuestionRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ title?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.title || `Question${number}`}</div>
}
