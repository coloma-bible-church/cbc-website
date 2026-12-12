'use client'
import type { SiteSetting } from '@/payload-types'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

import { dayName, formatTime } from './format'

/** "Sunday School: Sunday, 9:45 am" for each service in Site settings */
export const ServiceRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<NonNullable<SiteSetting['serviceTimes']>[number]>()

  const when = [dayName(data?.day), data?.time ? formatTime(data.time) : ''].filter(Boolean)
  if (!data?.name)
    return <div>{rowNumber !== undefined ? `Service ${rowNumber + 1}` : 'Service'}</div>
  return <div>{when.length ? `${data.name}: ${when.join(', ')}` : data.name}</div>
}
