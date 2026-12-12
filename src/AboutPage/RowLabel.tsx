'use client'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

/** "Sunday School, 9:45 am" for each service */
export const ServiceRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ name?: string | null; time?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  if (!data?.name) return <div>{`Service${number}`}</div>
  return <div>{data.time ? `${data.name}, ${data.time}` : data.name}</div>
}

/** The section's title, for each part of "What we believe" */
export const ArticleRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ title?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.title || `Section${number}`}</div>
}

/** The line itself, for each line of a service's description */
export const LineRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ text?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.text || `Line${number}`}</div>
}
