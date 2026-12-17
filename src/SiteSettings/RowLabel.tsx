'use client'
import type { SiteSetting } from '@/payload-types'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

import { serviceWhen } from './format'

/** "Sunday School: Sunday, 9:45 am" for each service in Site settings */
export const ServiceRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<NonNullable<SiteSetting['serviceTimes']>[number]>()

  const when = data ? serviceWhen(data) : ''
  if (!data?.name)
    return <div>{rowNumber !== undefined ? `Service ${rowNumber + 1}` : 'Service'}</div>
  return <div>{when ? `${data.name}: ${when}` : data.name}</div>
}
