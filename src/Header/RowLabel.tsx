'use client'
import { Header } from '@/payload-types'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

/** "Link 2: Sermons" for each link in the Header's and the Footer's lists */
export const RowLabel: React.FC<RowLabelProps> = () => {
  const data = useRowLabel<NonNullable<Header['navItems']>[number]>()

  const number = data.rowNumber !== undefined ? ` ${data.rowNumber + 1}` : ''
  const label = data?.data?.link?.label

  return <div>{label ? `Link${number}: ${label}` : `Link${number}`}</div>
}
