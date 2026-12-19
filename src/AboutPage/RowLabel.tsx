'use client'
import { useRowLabel } from '@payloadcms/ui'

import { serviceRowLabel, type SiteService } from './siteServices'

/**
 * "Sunday School: Sunday, 9:45 am" for each service, with the day and time from Site settings
 * (`services`, from ./SiteServiceAdmin); a row without one says to pick its service
 */
export const ServiceRowLabel: React.FC<{ services: SiteService[] }> = ({ services }) => {
  const { data, rowNumber } = useRowLabel<{ name?: string | null; service?: string | null }>()
  return (
    <div>
      {serviceRowLabel(data, services, rowNumber !== undefined ? rowNumber + 1 : undefined)}
    </div>
  )
}
